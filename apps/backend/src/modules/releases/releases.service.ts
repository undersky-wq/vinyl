import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ImageType, Prisma, User, UserRole } from '@prisma/client';
import sanitizeFilename from 'sanitize-filename';
import sharp from 'sharp';
import { createHash, randomUUID } from 'node:crypto';
import { AudioService } from '../audio/audio.service';
import { DiscogsService } from '../discogs/discogs.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { coverVariantKeys, ensureCoverVariants } from '../storage/cover-variants';
import { CreateManualReleaseDto, ManualTrackInput } from './dto/create-manual-release.dto';
import { CreateReleaseTrackDto } from './dto/create-release-track.dto';
import { CreateTimelineCommentDto } from './dto/create-timeline-comment.dto';
import { QueryReleasesDto } from './dto/query-releases.dto';
import { UpdateReleaseMetadataDto } from './dto/update-release-metadata.dto';
import { UpdateTimelineCommentDto } from './dto/update-timeline-comment.dto';
import { UpdateTrackMetadataDto } from './dto/update-track-metadata.dto';
import { musicLinkCopyKey, musicPlayKey } from './music-link-copy-key';
import { signedTrackArtwork } from './release-track-artwork';
import { signedSideCoverUrls } from './release-back-cover';

@Injectable()
export class ReleasesService {
  private readonly galleryLogger = new Logger('ReleaseGallery');
  private readonly recordingPublishes = new Set<string>();
  async getMusicEngagement(id: string) {
    await this.requireMusicRelease(id);
    const [favorites, plays, copies, downloads] = await Promise.all([
      this.prisma.favoriteTrack.count({ where: { track: { releaseId: id } } }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM "MusicPlay" WHERE "releaseId" = ${id}`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM "MusicLinkCopy" WHERE "releaseId" = ${id}`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM "MusicDownload" WHERE "releaseId" = ${id}`,
    ]);
    return { favorites, plays: Number(plays[0].count), copies: Number(copies[0].count), downloads: Number(downloads[0].count) };
  }

  async openMusicDownload(releaseId: string, trackId: string, userId: string, { count, allowCollectionTracks }: {
    count: boolean;
    allowCollectionTracks: boolean;
  }) {
    if (!userId) throw new ForbiddenException('Authentication required for download');
    const track = await this.prisma.track.findFirst({
      where: { id: trackId, releaseId, ...(allowCollectionTracks ? {} : { release: { OR: [{ isMix: true }, { isOriginal: true }] } }) },
      include: { audioFiles: { orderBy: { createdAt: 'asc' }, take: 1 }, release: { select: { artist: true, isMix: true, isOriginal: true } } },
    });
    const audio = track?.audioFiles[0];
    if (!track || !audio) throw new NotFoundException('Music audio unavailable');
    const key = audio.normalizedStorageKey || audio.storageKey;
    const stream = await this.storageService.openDownload(this.configService.get<string>('SELECTEL_S3_BUCKET_AUDIO') || 'audio', key);
    try {
      if (count && (track.release.isMix || track.release.isOriginal)) {
        await this.prisma.$executeRaw`INSERT INTO "MusicDownload" ("releaseId", "userId") VALUES (${releaseId}, ${userId}) ON CONFLICT DO NOTHING`;
      }
    } catch (error) { stream.destroy(); throw error; }
    const extension = key.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0] || '.mp3';
    const filename = sanitizeFilename(`${track.release.artist} - ${track.title}`).slice(0, 150) || 'Music';
    return { stream, filename: filename + extension, mimeType: audio.normalizedStorageKey ? audio.normalizedMimeType || 'audio/mpeg' : audio.mimeType };
  }

  async recordMusicLinkCopy(id: string, requestId: string, userId?: string) {
    await this.requireMusicRelease(id);
    const key = musicLinkCopyKey(requestId, userId);
    await this.prisma.$executeRaw`INSERT INTO "MusicLinkCopy" ("releaseId", "requestId") VALUES (${id}, ${key}) ON CONFLICT DO NOTHING`;
    return this.getMusicEngagement(id);
  }

  private async requireMusicRelease(id: string) {
    const release = await this.prisma.release.findFirst({ where: { id, OR: [{ isMix: true }, { isOriginal: true }] }, select: { id: true } });
    if (!release) throw new NotFoundException('Music release not found');
  }

  async recordMusicPlay(id: string, sessionId: string, userId?: string) {
    await this.requireMusicRelease(id);
    const key = musicPlayKey(sessionId, userId);
    await this.prisma.$executeRaw`INSERT INTO "MusicPlay" ("releaseId", "sessionId") VALUES (${id}, ${key}) ON CONFLICT DO NOTHING`;
    return this.getMusicEngagement(id);
  }

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly discogsService: DiscogsService,
    private readonly storageService: StorageService,
    private readonly audioService: AudioService,
  ) {}

  async createManualRelease(
    user: User,
    body: CreateManualReleaseDto,
    files: Array<Express.Multer.File>,
  ) {
    if (!body.djRecordingId) return this.storeManualRelease(user, body, files);

    const audio = files.find(file => file.fieldname === 'audio-0');
    if (!audio || body.isMix !== 'true' || body.isOriginal === 'true' || this.parseManualTracks(body.tracks).length !== 1) {
      throw new BadRequestException('A DJ recording must be posted as one mix with audio');
    }
    const id = 'dj-' + createHash('sha256').update(user.id + ':' + body.djRecordingId).digest('hex').slice(0, 32);
    if (this.recordingPublishes.has(id)) throw new ConflictException('This recording is already being uploaded');
    this.recordingPublishes.add(id);
    try {
      const existing = await this.prisma.release.findUnique({
        where: { id },
        select: { isMix: true, isOriginal: true, collectionItems: { select: { userId: true } } },
      });
      if (existing) {
        if (!existing.isMix || existing.isOriginal) throw new ConflictException('Recording identifier already in use');
        if (existing.collectionItems.some(item => item.userId === user.id)) return await this.findOne(id, true);
        if (existing.collectionItems.length) throw new ConflictException('Recording identifier already in use');
        await this.deleteRelease(id);
      }
      const prepared = await this.audioService.prepareRecordedMix(audio);
      return await this.storeManualRelease(user, body, files.map(file => file === audio ? prepared : file), id);
    } finally {
      this.recordingPublishes.delete(id);
    }
  }

  private async storeManualRelease(
    user: User,
    body: CreateManualReleaseDto,
    files: Array<Express.Multer.File>,
    recordingId?: string,
  ) {
    const tracks = this.parseManualTracks(body.tracks);
    if (body.isOriginal === 'true' && (tracks.length !== 1 || !files.some(file => file.fieldname === 'audio-0'))) {
      throw new BadRequestException('Tracks requires one composition with an MP3 file');
    }
    const styles = this.splitList(body.styles);
    const year: number | null = body.year ? Number(body.year) : null;

    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) {
      throw new BadRequestException('Invalid release year');
    }

    const discogsReleaseId = await this.getNextManualDiscogsId();
    const coverFile = files.find((file) => file.fieldname === 'cover') || null;
    const backCoverFile = files.find((file) => file.fieldname === 'backCover') || null;
    const audioFilesByTrackIndex = new Map<number, Express.Multer.File>();
    const collectionUserIds = [...new Set(['default-user', user.id])];
    const collectionItems = { create: collectionUserIds.map((userId) => ({ userId })) };

    await this.prisma.user.upsert({
      where: { id: 'default-user' },
      create: {
        id: 'default-user',
        displayName: 'Моя коллекция',
      },
      update: {},
    });

    for (const file of files) {
      const match = file.fieldname.match(/^audio-(\d+)$/);
      if (match) {
        audioFilesByTrackIndex.set(Number(match[1]), file);
      }
    }

    // Keep each uploaded file tied to its form row, not the database sort order.
    const trackRows = tracks.map((track, index) => ({
      id: randomUUID(),
      position: track.position?.trim() || `${index + 1}`,
      title: track.title.trim(),
      artists: track.artist?.trim() ? [track.artist.trim()] : [],
      bpm: this.parseOptionalBpm(track.bpm),
      key: track.key?.trim() || null,
    }));

    const createdRelease = await this.prisma.release.create({
      data: {
        ...(recordingId ? { id: recordingId } : { collectionItems }),
        discogsReleaseId,
        artist: body.artist.trim(),
        title: body.title.trim(),
        year,
        country: body.country?.trim() || null,
        genres: [],
        styles,
        // Originals share the mix playback/comment pipeline, but have their own section.
        isMix: body.isMix === 'true' || body.isOriginal === 'true',
        isOriginal: body.isOriginal === 'true',
        tracks: {
          create: trackRows,
        },
      },
    });

    try {
      if (coverFile) {
        await this.uploadManualCover(createdRelease.id, coverFile);
      }

      if (backCoverFile) {
        await this.uploadBackCover(createdRelease.id, backCoverFile);
      }

      for (const [index, track] of trackRows.entries()) {
        const file = audioFilesByTrackIndex.get(index);
        if (file) await this.audioService.uploadAudio(file, { trackId: track.id, userId: user.id });
      }
      if (recordingId) {
        await this.prisma.release.update({ where: { id: recordingId }, data: { collectionItems } });
      }
    } catch (error) {
      if (recordingId) await this.deleteRelease(recordingId).catch(() => undefined);
      throw error;
    }

    return this.findOne(createdRelease.id, true);
  }

  async findAll(query: QueryReleasesDto, includeAudioUrls = false, includeMixAudioUrls = includeAudioUrls) {
    const userId = query.userId || 'default-user';
    const summaryOnly = query.summary === 'true';
    const take = query.limit ? Math.min(Math.max(Number(query.limit), 1), 48) : undefined;
    const skip = query.offset ? Math.max(Number(query.offset), 0) : undefined;
    const search = query.search?.trim();
    const searchReleaseIds = search ? await this.findReleaseIdsBySearch(userId, search) : [];
    const genres = query.genre
      ? query.genre
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      : [];
    const styles = query.style
      ? query.style
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      : [];
    const where: Prisma.ReleaseWhereInput = {
      collectionItems: {
        some: {
          userId,
        },
      },
      ...(query.allTypes === 'true' ? {} : { isMix: query.isOriginal === 'true' || query.isMix === 'true', isOriginal: query.isOriginal === 'true' }),
      ...(genres.length ? { genres: { hasSome: genres } } : {}),
      ...(styles.length ? { styles: { hasSome: styles } } : {}),
      ...(search
        ? {
            id: { in: searchReleaseIds },
          }
        : {}),
      ...(query.hasAudio === 'true'
        ? {
            tracks: {
              some: {
                audioFiles: {
                  some: {},
                },
              },
            },
          }
        : {}),
      ...(query.bpm || query.key
        ? {
            tracks: {
              some: {
                ...(query.bpm ? { bpm: Number(query.bpm) } : {}),
                ...(query.key ? { key: query.key } : {}),
              },
            },
          }
        : {}),
    };

    if (query.catalog === 'true') {
      const catalog = await this.prisma.release.findMany({
        where,
        ...(typeof skip === 'number' ? { skip } : {}),
        ...(typeof take === 'number' ? { take } : {}),
        select: {
          id: true, artist: true, title: true, year: true, labels: true, styles: true, isMix: true, isOriginal: true,
          coverImageUrl: true, coverStorageKey: true, coverStorageUrl: true,
          coverThumbStorageKey: true, coverThumbStorageUrl: true,
          coverMediumStorageKey: true, coverMediumStorageUrl: true,
          images: { where: { OR: [{ isBackCover: true }, { isSecondFrontCover: true }, { isSecondBackCover: true }] } },
          tracks: { select: { title: true, _count: { select: { audioFiles: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
      });
      return Promise.all(catalog.map(({ tracks, ...release }) => this.signReleaseUrls({
        ...release,
        tracks: [],
        tracksLoaded: false,
        trackCount: tracks.length,
        trackSearchText: tracks.map(track => track.title).join(' '),
        audioComplete: tracks.length > 0 && tracks.every(track => track._count.audioFiles > 0),
      })));
    }

    const releases = summaryOnly
      ? await this.prisma.release.findMany({
          where,
          ...(typeof skip === 'number' ? { skip } : {}),
          ...(typeof take === 'number' ? { take } : {}),
          select: {
            id: true,
            artist: true,
            title: true,
            year: true,
            genres: true,
            labels: true,
            styles: true,
            isMix: true,
            isOriginal: true,
            coverImageUrl: true,
            coverStorageKey: true,
            coverStorageUrl: true,
            coverThumbStorageKey: true,
            coverThumbStorageUrl: true,
            coverMediumStorageKey: true,
            coverMediumStorageUrl: true,
            images: { where: { OR: [{ isBackCover: true }, { isSecondFrontCover: true }, { isSecondBackCover: true }] } },
            tracks: {
              select: {
                id: true,
                title: true,
                position: true,
                artists: true,
                waveformData: true,
                durationRaw: true,
                durationSec: true,
                audioFiles: true,
              },
            },
          },
          orderBy:
            query.isMix === 'true'
              ? [
                  {
                    year: {
                      sort: 'desc',
                      nulls: 'last',
                    },
                  },
                  {
                    updatedAt: 'desc',
                  },
                ]
              : {
                  updatedAt: 'desc',
                },
        })
      : await this.prisma.release.findMany({
          where,
          ...(typeof skip === 'number' ? { skip } : {}),
          ...(typeof take === 'number' ? { take } : {}),
          include: {
            tracks: {
              include: {
                audioFiles: true,
              },
            },
            collectionItems: {
              where: {
                userId,
              },
            },
          },
          orderBy:
            query.isMix === 'true'
              ? [
                  {
                    year: {
                      sort: 'desc',
                      nulls: 'last',
                    },
                  },
                  {
                    updatedAt: 'desc',
                  },
                ]
              : {
                  updatedAt: 'desc',
                },
        });

    return Promise.all(releases.map((release) => this.signReleaseUrls(release, includeAudioUrls, includeMixAudioUrls)));
  }

  async findStyles(query: QueryReleasesDto) {
    const userId = query.userId || 'default-user';
    const releases = await this.prisma.release.findMany({
      where: {
        collectionItems: {
          some: {
            userId,
          },
        },
        isMix: query.isOriginal === 'true' || query.isMix === 'true',
        isOriginal: query.isOriginal === 'true',
      },
      select: {
        styles: true,
      },
    });
    const counts = new Map<string, number>();

    for (const release of releases) {
      for (const style of release.styles) {
        if (!style.trim()) {
          continue;
        }

        counts.set(style, (counts.get(style) || 0) + 1);
      }
    }

    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }

  async findSearchSuggestions(query: QueryReleasesDto) {
    const userId = query.userId || 'default-user';
    const search = query.search?.trim();

    if (!search || search.length < 2) {
      return [];
    }

    const searchReleaseIds = await this.findReleaseIdsBySearch(userId, search);
    const releases = await this.prisma.release.findMany({
      where: {
        collectionItems: {
          some: {
            userId,
          },
        },
        id: { in: searchReleaseIds },
      },
      take: 16,
      include: {
        tracks: {
          take: 12,
          orderBy: {
            position: 'asc',
          },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    const suggestions = new Map<string, {
      id: string;
      label: string;
      meta: string;
      type: 'artist' | 'release' | 'track';
      search: string;
      releaseId?: string;
    }>();

    for (const release of releases) {
      if (release.artist.toLowerCase().includes(search.toLowerCase())) {
        suggestions.set(`artist:${release.artist}`, {
          id: `artist:${release.artist}`,
          label: release.artist,
          meta: 'Artist',
          type: 'artist',
          search: release.artist,
        });
      }

      if (release.title.toLowerCase().includes(search.toLowerCase())) {
        suggestions.set(`release:${release.id}`, {
          id: `release:${release.id}`,
          label: release.title,
          meta: release.year ? `${release.artist} • ${release.year}` : release.artist,
          type: 'release',
          search: release.title,
          releaseId: release.id,
        });
      }

      for (const track of release.tracks) {
        const trackArtist = track.artists.length ? track.artists.join(', ') : release.artist;
        const matchesTrack =
          track.title.toLowerCase().includes(search.toLowerCase()) ||
          trackArtist.toLowerCase().includes(search.toLowerCase());

        if (!matchesTrack) {
          continue;
        }

        suggestions.set(`track:${track.id}`, {
          id: `track:${track.id}`,
          label: track.title,
          meta: `${track.artists.length ? track.artists.join(', ') : release.artist} • ${release.title}`,
          type: 'track',
          search: track.title,
          releaseId: release.id,
        });
      }
    }

    return [...suggestions.values()].slice(0, 8);
  }

  private async findReleaseIdsBySearch(userId: string, search: string) {
    const pattern = `%${search}%`;
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT r.id
      FROM "Release" r
      INNER JOIN "CollectionItem" c ON c."releaseId" = r.id
      LEFT JOIN "Track" t ON t."releaseId" = r.id
      WHERE c."userId" = ${userId}
        AND (
          r.artist ILIKE ${pattern}
          OR r.title ILIKE ${pattern}
          OR t.title ILIKE ${pattern}
          OR array_to_string(t.artists, ' ') ILIKE ${pattern}
        )
    `;

    return rows.map((row) => row.id);
  }

  async findLibraryFeed(query: QueryReleasesDto, includeAudioUrls = false, includeMixAudioUrls = includeAudioUrls) {
    const userId = query.userId || 'default-user';
    const take = query.limit ? Math.min(Math.max(Number(query.limit), 1), 60) : 40;
    const skip = query.offset ? Math.max(Number(query.offset), 0) : 0;
    const styles = this.splitList(query.style);
    const artist = query.artist?.trim();
    const keys = this.splitList(query.key);
    const search = query.search?.trim();
    const searchReleaseIds = search ? await this.findReleaseIdsBySearch(userId, search) : [];

    const trackWhere: Prisma.TrackWhereInput = {
      audioFiles: {
        some: {},
      },
      ...(artist
        ? {
            OR: [
              {
                artists: {
                  has: artist,
                },
              },
              {
                release: {
                  artist,
                },
              },
            ],
          }
        : {}),
      ...(keys.length ? { key: { in: keys } } : {}),
    };
    const where: Prisma.ReleaseWhereInput = {
      collectionItems: {
        some: {
          userId,
        },
      },
      isMix: query.isOriginal === 'true' || query.isMix === 'true',
      isOriginal: query.isOriginal === 'true',
      ...(styles.length ? { styles: { hasSome: styles } } : {}),
      ...(search
        ? {
            id: {
              in: searchReleaseIds,
            },
          }
        : {}),
      tracks: {
        some: trackWhere,
      },
    };
    const [total, collectionTotal, totalTracks, releases, optionsSource] = await Promise.all([
      this.prisma.release.count({ where }),
      this.prisma.release.count({
        where: {
          collectionItems: { some: { userId } },
          isMix: query.isOriginal === 'true' || query.isMix === 'true',
          isOriginal: query.isOriginal === 'true',
        },
      }),
      this.prisma.track.count({
        where: {
          ...trackWhere,
          release: {
            is: where,
          },
        },
      }),
      this.prisma.release.findMany({
        where,
        skip,
        take,
        include: {
          // Count missing audio across the whole release, not just the filtered library rows.
          _count: {
            select: {
              tracks: { where: { audioFiles: { none: {} } } },
            },
          },
          tracks: {
            where: trackWhere,
            include: {
              audioFiles: true,
            },
            orderBy: {
              position: 'asc',
            },
          },
        },
        orderBy:
          query.isMix === 'true'
            ? [
                {
                  year: {
                    sort: 'desc',
                    nulls: 'last',
                  },
                },
                {
                  updatedAt: 'desc',
                },
              ]
            : {
                updatedAt: 'desc',
              },
      }),
      this.prisma.release.findMany({
        where: {
          collectionItems: {
            some: {
              userId,
            },
          },
          isMix: query.isOriginal === 'true' || query.isMix === 'true',
          isOriginal: query.isOriginal === 'true',
          tracks: {
            some: {
              audioFiles: {
                some: {},
              },
            },
          },
        },
        select: {
          artist: true,
          styles: true,
          tracks: {
            where: {
              audioFiles: {
                some: {},
              },
            },
            select: {
              artists: true,
              key: true,
            },
          },
        },
      }),
    ]);

    const signedReleases = await Promise.all(
      releases.map(({ _count, ...release }) =>
        this.signReleaseUrls({
          ...release,
          audioComplete: release.tracks.length > 0 && _count.tracks === 0,
        }, includeAudioUrls, includeMixAudioUrls),
      ),
    );

    return {
      releases: signedReleases,
      total,
      collectionTotal,
      totalTracks,
      hasMore: skip + signedReleases.length < total,
      options: this.buildLibraryOptions(optionsSource),
    };
  }

  async findLibraryQueue(query: QueryReleasesDto, includeAudioUrls = false, includeMixAudioUrls = includeAudioUrls) {
    const userId = query.userId || 'default-user';
    const styles = this.splitList(query.style);
    const keys = this.splitList(query.key);
    const search = query.search?.trim();
    const searchReleaseIds = search ? await this.findReleaseIdsBySearch(userId, search) : [];
    const audioBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_AUDIO') || 'audio';
    const coversBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';

    const trackWhere: Prisma.TrackWhereInput = {
      audioFiles: {
        some: {},
      },
      ...(keys.length ? { key: { in: keys } } : {}),
      release: {
        is: {
          collectionItems: {
            some: {
              userId,
            },
          },
          isMix: query.isOriginal === 'true' || query.isMix === 'true',
          isOriginal: query.isOriginal === 'true',
          ...(styles.length ? { styles: { hasSome: styles } } : {}),
          ...(search
            ? {
                id: {
                  in: searchReleaseIds,
                },
              }
            : {}),
        },
      },
    };

    const tracks = await this.prisma.track.findMany({
      where: trackWhere,
      include: {
        audioFiles: true,
        release: { include: { images: { where: { OR: [{ isBackCover: true }, { isSecondFrontCover: true }, { isSecondBackCover: true }] } } } },
      },
      orderBy: [
        {
          release: {
            updatedAt: 'desc',
          },
        },
        {
          position: 'asc',
        },
      ],
    });

    return Promise.all(
      tracks.map(async (track) => {
        const audioFile = track.audioFiles[0];
        const audioUrl = audioFile && (track.release.isOriginal || (track.release.isMix ? includeMixAudioUrls : includeAudioUrls))
          ? (await this.storageService.getSignedObjectUrl(
              audioBucket,
              audioFile.normalizedStorageKey || audioFile.storageKey,
            )) ||
            audioFile.normalizedStorageUrl ||
            audioFile.storageUrl
          : null;
        const artwork = await signedTrackArtwork(track.release, track.position, key => this.storageService.getSignedObjectUrl(coversBucket, key));

        return {
          id: track.id,
          title: track.title,
          artist: track.artists.length ? track.artists.join(', ') : track.release.artist,
          audioUrl,
          isPublic: track.release.isMix,
          isOriginal: track.release.isOriginal,
          ...artwork,
          releaseId: track.releaseId,
          durationRaw: track.durationRaw,
          durationSec: track.durationSec,
          position: track.position,
          waveformData: track.waveformData,
        };
      }),
    );
  }

  async findOne(id: string, includeAudioUrls = false, includeMixAudioUrls = includeAudioUrls) {
    const release = await this.prisma.release.findUnique({
      where: { id },
      include: {
        images: true,
        tracks: {
          include: {
            audioFiles: true,
            storeLinks: true,
          },
          orderBy: {
            position: 'asc',
          },
        },
      },
    });

    if (!release) {
      return null;
    }

    return this.signReleaseUrls(release, includeAudioUrls, includeMixAudioUrls);
  }

  async findTimelineComments(releaseId: string, viewerId?: string) {
    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      select: { id: true },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    const comments = await this.prisma.timelineComment.findMany({
      where: { releaseId },
      include: {
        _count: { select: { likes: true } },
        likes: { where: { userId: viewerId || '' }, select: { userId: true } },
        user: {
          select: {
            id: true,
            displayName: true,
            avatarStorageKey: true,
            avatarStorageUrl: true,
          },
        },
      },
      orderBy: [
        {
          second: 'asc',
        },
        {
          createdAt: 'asc',
        },
      ],
    });

    return Promise.all(comments.map(async ({ likes, _count, ...comment }) => ({
      ...await this.signTimelineComment(comment), likeCount: _count.likes, likedByMe: likes.length > 0,
    })));
  }

  async setTimelineCommentLike(releaseId: string, commentId: string, userId: string, liked: boolean) {
    return this.prisma.$transaction(async tx => {
      const comment = await tx.timelineComment.findFirst({where: {id: commentId, releaseId}, select: {id: true}});
      if (!comment) throw new NotFoundException('Comment not found');
      if (liked) {
        await tx.timelineCommentLike.upsert({where: {commentId_userId: {commentId, userId}}, create: {commentId, userId}, update: {}});
      } else {
        await tx.timelineCommentLike.deleteMany({where: {commentId, userId}});
      }
      return {likeCount: await tx.timelineCommentLike.count({where: {commentId}}), likedByMe: liked};
    });
  }

  async createTimelineComment(releaseId: string, user: User, dto: CreateTimelineCommentDto) {
    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      select: { id: true },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    const text = dto.text.trim();
    if (!text) {
      throw new BadRequestException('Comment text is required');
    }

    const comment = await this.prisma.timelineComment.create({
      data: {
        releaseId,
        userId: user.id,
        second: Math.max(0, Math.floor(dto.second)),
        text: text.slice(0, 280),
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            avatarStorageKey: true,
            avatarStorageUrl: true,
          },
        },
      },
    });

    return this.signTimelineComment(comment);
  }

  async updateTimelineComment(
    releaseId: string,
    commentId: string,
    user: User,
    dto: UpdateTimelineCommentDto,
  ) {
    const comment = await this.prisma.timelineComment.findUnique({
      where: { id: commentId },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            avatarStorageKey: true,
            avatarStorageUrl: true,
          },
        },
      },
    });

    if (!comment || comment.releaseId !== releaseId) {
      throw new NotFoundException('Comment not found');
    }

    if (comment.userId !== user.id && user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Comment can be edited only by its author or admin');
    }

    const text = dto.text.trim();
    if (!text) {
      throw new BadRequestException('Comment text is required');
    }

    const updatedComment = await this.prisma.timelineComment.update({
      where: { id: commentId },
      data: {
        text: text.slice(0, 280),
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            avatarStorageKey: true,
            avatarStorageUrl: true,
          },
        },
      },
    });

    return this.signTimelineComment(updatedComment);
  }

  async deleteTimelineComment(releaseId: string, commentId: string, user: User) {
    const comment = await this.prisma.timelineComment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        releaseId: true,
        userId: true,
      },
    });

    if (!comment || comment.releaseId !== releaseId) {
      throw new NotFoundException('Comment not found');
    }

    if (comment.userId !== user.id && user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Comment can be deleted only by its author or admin');
    }

    await this.prisma.timelineComment.delete({
      where: { id: commentId },
    });

    return { deleted: true };
  }

  async deleteRelease(id: string) {
    const release = await this.prisma.release.findUnique({
      where: { id },
      include: {
        images: true,
        tracks: {
          include: {
            audioFiles: true,
          },
        },
      },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    const coversBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const audioBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_AUDIO') || 'audio';
    const coverKeys = [
      release.coverStorageKey,
      release.coverThumbStorageKey,
      release.coverMediumStorageKey,
      ...release.images.flatMap((image) => [image.storageKey, image.thumbStorageKey, image.mediumStorageKey]),
    ].filter((key): key is string => Boolean(key));
    const audioKeys = release.tracks.flatMap((track) =>
      track.audioFiles.flatMap((audioFile) =>
        [audioFile.storageKey, audioFile.normalizedStorageKey].filter(
          (key): key is string => Boolean(key),
        ),
      ),
    );

    await Promise.all([
      ...[...new Set(coverKeys)].map((key) => this.deleteStorageObject(coversBucket, key)),
      ...[...new Set(audioKeys)].map((key) => this.deleteStorageObject(audioBucket, key)),
    ]);

    await this.prisma.release.delete({
      where: { id },
    });

    return { deleted: true };
  }

  async removeCover(id: string) {
    // Detach the artwork; keep the original storage object recoverable.
    await this.prisma.release.update({ where: { id }, data: {
      coverImageUrl: null, coverStorageKey: null, coverStorageUrl: null,
      coverThumbStorageKey: null, coverThumbStorageUrl: null,
      coverMediumStorageKey: null, coverMediumStorageUrl: null,
      images: { updateMany: { where: { type: ImageType.COVER }, data: { type: ImageType.GALLERY } } },
    } });
    return { success: true };
  }

  async uploadCover(id: string, file: Express.Multer.File) {
    const release = await this.prisma.release.findUnique({
      where: { id },
      include: {
        images: true,
      },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    await this.uploadReleaseCover(release, file);
    return this.findOne(id, true);
  }

  async selectCover(id: string, imageId: string, side: 'front' | 'back' | 'front2' | 'back2') {
    if (!['front', 'back', 'front2', 'back2'].includes(side)) throw new BadRequestException('Invalid cover side');
    const image = await this.prisma.image.findFirst({ where: { id: imageId, releaseId: id }, include: {
      release: { select: { coverStorageKey: true, coverThumbStorageKey: true, coverMediumStorageKey: true } },
    } });
    if (!image) throw new NotFoundException('Release image not found');
    const bucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const currentFront = image.release?.coverStorageKey === image.storageKey ? image.release : undefined;
    const variants = await ensureCoverVariants(this.storageService, bucket, image.storageKey, undefined, {
      thumbStorageKey: image.thumbStorageKey || currentFront?.coverThumbStorageKey,
      mediumStorageKey: image.mediumStorageKey || currentFront?.coverMediumStorageKey,
    });
    const [thumbUrl, mediumUrl] = await Promise.all([
      this.storageService.getSignedObjectUrl(bucket, variants.thumbStorageKey),
      this.storageService.getSignedObjectUrl(bucket, variants.mediumStorageKey),
    ]);
    await this.prisma.$transaction(async tx => {
      // Updating the release first serializes simultaneous side changes for it.
      await tx.release.update({ where: { id }, data: side === 'front' ? {
        coverStorageKey: image.storageKey, coverStorageUrl: image.url, coverImageUrl: image.url,
        coverThumbStorageKey: variants.thumbStorageKey, coverThumbStorageUrl: thumbUrl,
        coverMediumStorageKey: variants.mediumStorageKey, coverMediumStorageUrl: mediumUrl,
      } : { updatedAt: new Date() } });
      await tx.image.update({ where: { id: image.id }, data: variants });
      if (side === 'front') {
        await tx.image.updateMany({ where: { releaseId: id, type: ImageType.COVER }, data: { type: ImageType.GALLERY } });
        await tx.image.update({ where: { id: image.id }, data: { type: ImageType.COVER } });
      } else {
        const flag = side === 'front2' ? 'isSecondFrontCover' : side === 'back2' ? 'isSecondBackCover' : 'isBackCover';
        await tx.image.updateMany({ where: { releaseId: id, [flag]: true }, data: { [flag]: false } });
        await tx.image.update({ where: { id: image.id }, data: { [flag]: true } });
      }
    });
    return this.findOne(id, true);
  }

  async readGalleryImage(id: string, imageId: string) {
    const image = await this.prisma.image.findFirst({ where: { id: imageId, releaseId: id } });
    if (!image) throw new NotFoundException('Release image not found');
    const bucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const stream = await this.storageService.openDownload(bucket, image.storageKey);
    const chunks: Buffer[] = []; let size = 0;
    try {
      for await (const part of stream) {
        const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
        size += chunk.length;
        if (size > 20 * 1024 * 1024) throw new BadRequestException('Image exceeds 20 MB');
        chunks.push(chunk);
      }
    } finally { stream.destroy(); }
    const buffer = Buffer.concat(chunks);
    const metadata = await sharp(buffer, { limitInputPixels: 40000000 }).metadata();
    if (!['jpeg', 'png', 'webp', 'heif'].includes(metadata.format || '')) throw new BadRequestException('Unsupported gallery image format');
    const mime = metadata.format === 'png' ? 'image/png' : metadata.format === 'webp' ? 'image/webp' : metadata.format === 'heif' ? 'image/avif' : 'image/jpeg';
    return { buffer, mime };
  }

  async copyGalleryImage(id: string, imageId: string) {
    const { buffer, mime } = await this.readGalleryImage(id, imageId);
    return this.saveGalleryImage(id, { buffer, mimetype: mime } as Express.Multer.File, undefined, true);
  }

  async saveGalleryImage(id: string, file: Express.Multer.File, imageId?: string, keepOriginal = false) {
    if (!file || !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.mimetype) || file.buffer.length > 20 * 1024 * 1024) {
      throw new BadRequestException('Choose a JPEG, PNG, WebP or AVIF image under 20 MB');
    }
    if (!await this.prisma.release.findUnique({ where: { id }, select: { id: true } })) throw new NotFoundException('Release not found');
    if (imageId && !await this.prisma.image.findFirst({ where: { id: imageId, releaseId: id } })) throw new NotFoundException('Release image not found');
    const bucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const extension = keepOriginal ? file.mimetype.split('/')[1].replace('jpeg', 'jpg') : 'webp';
    const storageKey = `covers/manual/${id}/gallery.${randomUUID()}.${extension}`;
    const buffer = keepOriginal ? file.buffer : await sharp(file.buffer, { limitInputPixels: 40000000 }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
    const variants = coverVariantKeys(storageKey);
    const oldKeys: string[] = [];
    try {
      await ensureCoverVariants(this.storageService, bucket, storageKey, buffer);
      const url = await this.storageService.uploadObject({ bucket, key: storageKey, body: buffer, contentType: keepOriginal ? file.mimetype : 'image/webp' });
      const [thumbUrl, mediumUrl] = await Promise.all([
        this.storageService.getSignedObjectUrl(bucket, variants.thumbStorageKey),
        this.storageService.getSignedObjectUrl(bucket, variants.mediumStorageKey),
      ]);
      await this.prisma.$transaction(async tx => {
        const release = await tx.release.update({ where: { id }, data: { updatedAt: new Date() } });
        if (!imageId) {
          await tx.image.create({ data: { releaseId: id, type: ImageType.GALLERY, storageKey, url: url || '', ...variants } });
          return;
        }
        const image = await tx.image.findFirst({ where: { id: imageId, releaseId: id } });
        if (!image) throw new NotFoundException('Release image not found');
        oldKeys.push(...[image.storageKey, image.thumbStorageKey, image.mediumStorageKey].filter((key): key is string => Boolean(key)));
        // Keep the image ID and all selected side flags when replacing pixels.
        await tx.image.update({ where: { id: image.id }, data: { storageKey, url: url || '', ...variants } });
        if (image.type === ImageType.COVER || release.coverStorageKey === image.storageKey) {
          await tx.release.update({ where: { id }, data: {
            coverStorageKey: storageKey, coverStorageUrl: url, coverImageUrl: url,
            coverThumbStorageKey: variants.thumbStorageKey, coverThumbStorageUrl: thumbUrl,
            coverMediumStorageKey: variants.mediumStorageKey, coverMediumStorageUrl: mediumUrl,
          } });
        }
      });
    } catch (error) {
      await this.removeUnusedGalleryFiles([storageKey, variants.thumbStorageKey, variants.mediumStorageKey]).catch(() => undefined);
      throw error;
    }
    await this.removeUnusedGalleryFiles(oldKeys).catch(() => this.galleryLogger.warn('Could not remove unreferenced old image files after editing'));
    return this.findOne(id, true);
  }

  private async removeUnusedGalleryFiles(keys: string[]) {
    const bucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    for (const key of new Set(keys)) {
      const [images, releases] = await Promise.all([
        this.prisma.image.count({ where: { OR: [{ storageKey: key }, { thumbStorageKey: key }, { mediumStorageKey: key }] } }),
        this.prisma.release.count({ where: { OR: [{ coverStorageKey: key }, { coverThumbStorageKey: key }, { coverMediumStorageKey: key }] } }),
      ]);
      if (!images && !releases) await this.storageService.deleteObject(bucket, key);
    }
  }

  async deleteGalleryImage(id: string, imageId: string, detach = false) {
    if (detach) {
      const keys = await this.prisma.$transaction(async tx => {
        const release = await tx.release.update({ where: { id }, data: { updatedAt: new Date() } });
        const image = await tx.image.findFirst({ where: { id: imageId, releaseId: id } });
        if (!image) throw new NotFoundException('Release image not found');
        if (image.type === ImageType.COVER || release.coverStorageKey === image.storageKey) {
          await tx.release.update({ where: { id }, data: { coverStorageKey: null, coverStorageUrl: null, coverImageUrl: null, coverThumbStorageKey: null, coverThumbStorageUrl: null, coverMediumStorageKey: null, coverMediumStorageUrl: null } });
        }
        await tx.image.delete({ where: { id: image.id } });
        return [image.storageKey, image.thumbStorageKey, image.mediumStorageKey].filter((key): key is string => Boolean(key));
      });
      await this.removeUnusedGalleryFiles(keys);
      return this.findOne(id, true);
    }
    const image = await this.prisma.image.findFirst({ where: { id: imageId, releaseId: id } });
    if (!image) throw new NotFoundException('Release image not found');
    const referenced = await this.prisma.release.count({ where: { OR: [
      { coverStorageKey: image.storageKey }, { coverThumbStorageKey: image.storageKey }, { coverMediumStorageKey: image.storageKey },
    ] } });
    if (referenced || image.isBackCover || image.isSecondFrontCover || image.isSecondBackCover) {
      throw new BadRequestException('Сначала выберите другую лицевую или обратную обложку.');
    }
    const bucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    // Do not hide storage failures: the editor must not report a file as removed while it remains on disk.
    for (const key of new Set([image.thumbStorageKey, image.mediumStorageKey].filter((key): key is string => Boolean(key) && key !== image.storageKey))) {
      await this.storageService.deleteObject(bucket, key);
    }
    await this.storageService.deleteObject(bucket, image.storageKey);
    await this.prisma.image.delete({ where: { id: image.id } });
    return this.findOne(id, true);
  }

  async removeBackCover(id: string, side: string = 'back') {
    if (!['back', 'front2', 'back2'].includes(side)) throw new BadRequestException('Invalid cover side');
    const flag = side === 'front2' ? 'isSecondFrontCover' : side === 'back2' ? 'isSecondBackCover' : 'isBackCover';
    await this.prisma.$transaction(async tx => {
      await tx.release.update({ where: { id }, data: { updatedAt: new Date() } });
      await tx.image.updateMany({ where: { releaseId: id, [flag]: true }, data: { [flag]: false } });
    });
    return { success: true };
  }

  async uploadBackCover(id: string, file: Express.Multer.File, side: string = 'back') {
    if (!['back', 'front2', 'back2'].includes(side)) throw new BadRequestException('Invalid cover side');
    const flag = side === 'front2' ? 'isSecondFrontCover' : side === 'back2' ? 'isSecondBackCover' : 'isBackCover';
    if (!file) {
      throw new BadRequestException('Back cover file is required');
    }
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Back cover must be an image');
    }
    const release = await this.prisma.release.findUnique({ where: { id }, select: { id: true } });
    if (!release) {
      throw new NotFoundException('Release not found');
    }

    const coversBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const storageKey = `covers/manual/${id}/${side}.${randomUUID()}.webp`;
    const buffer = await sharp(file.buffer)
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
    const url = await this.storageService.uploadObject({
      bucket: coversBucket,
      key: storageKey,
      body: buffer,
      contentType: 'image/webp',
    });
    const variants = await ensureCoverVariants(this.storageService, coversBucket, storageKey, buffer);
    await this.prisma.$transaction(async tx => {
      await tx.release.update({ where: { id }, data: { updatedAt: new Date() } });
      await tx.image.updateMany({ where: { releaseId: id, [flag]: true }, data: { [flag]: false } });
      await tx.image.create({ data: { releaseId: id, type: ImageType.GALLERY, [flag]: true, url: url || '', storageKey, ...variants } });
    });
    return this.findOne(id, true);
  }

  async updateReleaseStyles(id: string, styles: string[]) {
    const normalizedStyles = [
      ...new Map(
        styles
          .map((style) => style.trim())
          .filter(Boolean)
          .map((style) => [style.toLocaleLowerCase(), style] as const),
      ).values(),
    ];

    await this.prisma.release.update({
      where: { id },
      data: {
        styles: normalizedStyles,
      },
    });

    const updatedRelease = await this.prisma.release.findUnique({
      where: { id },
      include: {
        images: true,
        tracks: {
          include: {
            audioFiles: true,
            storeLinks: true,
          },
          orderBy: {
            position: 'asc',
          },
        },
      },
    });

    if (!updatedRelease) {
      throw new NotFoundException('Release not found');
    }

    return this.signReleaseUrls(updatedRelease, true);
  }

  async updateReleaseMetadata(id: string, dto: UpdateReleaseMetadataDto) {
    const data: Prisma.ReleaseUpdateInput = {};

    if (dto.labels !== undefined) {
      if (!Array.isArray(dto.labels) || dto.labels.length > 30 || dto.labels.some(label => typeof label !== 'string' || label.length > 200)) {
        throw new BadRequestException('Labels must be an array of up to 30 names, each at most 200 characters');
      }
      data.labels = [...new Set(dto.labels.map(label => label.trim()).filter(Boolean))];
    }

    if ('artist' in dto) {
      const artist = dto.artist?.trim();
      if (!artist) {
        throw new BadRequestException('Release artist is required');
      }
      data.artist = artist;
    }

    if ('title' in dto) {
      const title = dto.title?.trim();
      if (!title) {
        throw new BadRequestException('Release title is required');
      }
      data.title = title;
    }

    if ('year' in dto) {
      data.year = dto.year ?? null;
    }

    const updatedRelease = await this.prisma.release.update({
      where: { id },
      data,
      include: {
        images: true,
        tracks: {
          include: {
            audioFiles: true,
            storeLinks: true,
          },
          orderBy: {
            position: 'asc',
          },
        },
      },
    });

    return this.signReleaseUrls(updatedRelease, true);
  }

  async updateTrackMetadata(trackId: string, dto: UpdateTrackMetadataDto) {
    const data: Prisma.TrackUpdateInput = {};
    if (dto.position !== undefined) {
      const position = typeof dto.position === 'string' ? dto.position.trim() : '';
      if (!position || position.length > 32) throw new BadRequestException('Track position must contain 1 to 32 characters');
      data.position = position;
    }

    if (dto.bpm !== undefined) {
      data.bpm = dto.bpm ?? null;
    }

    if (dto.key !== undefined) {
      data.key = dto.key?.trim() || null;
    }

    if (dto.title !== undefined) {
      const title = dto.title?.trim();
      if (!title) {
        if (dto.bpm !== undefined || dto.key !== undefined || dto.artists !== undefined) {
          delete data.title;
        } else {
          throw new BadRequestException('Track title is required');
        }
      } else {
        data.title = title;
      }
    }

    if (dto.artists !== undefined) {
      data.artists = (dto.artists || []).map((artist) => artist.trim()).filter(Boolean);
    }

    return this.prisma.track.update({
      where: { id: trackId },
      data,
    }).catch(error => {
      if (dto.position !== undefined && error?.code === 'P2002') throw new BadRequestException('A track with this position and title already exists');
      throw error;
    });
  }

  async createTrack(releaseId: string, dto: CreateReleaseTrackDto) {
    const title = dto.title?.trim();
    if (!title) {
      throw new BadRequestException('Track title is required');
    }

    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      select: { id: true },
    });
    const trackCount = await this.prisma.track.count({
      where: { releaseId },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    const fallbackPosition = `${trackCount + 1}`;
    return this.prisma.track.create({
      data: {
        releaseId,
        position: dto.position?.trim() || fallbackPosition,
        title,
        artists: dto.artist?.trim() ? [dto.artist.trim()] : [],
      },
      include: {
        audioFiles: true,
        storeLinks: true,
      },
    });
  }

  async deleteTrack(trackId: string) {
    const track = await this.prisma.track.findUnique({
      where: { id: trackId },
      include: {
        audioFiles: true,
      },
    });

    if (!track) {
      throw new NotFoundException('Track not found');
    }

    const audioBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_AUDIO') || '';
    await Promise.all(
      track.audioFiles.flatMap((audioFile) =>
        [audioFile.storageKey, audioFile.normalizedStorageKey]
          .filter((key): key is string => Boolean(key))
          .map((key) => this.storageService.deleteObject(audioBucket, key)),
      ),
    );

    await this.prisma.track.delete({
      where: { id: trackId },
    });

    return { deleted: true };
  }

  private parseManualTracks(rawTracks?: string) {
    if (!rawTracks) {
      throw new BadRequestException('At least one track is required');
    }

    let parsed: ManualTrackInput[];
    try {
      parsed = JSON.parse(rawTracks) as ManualTrackInput[];
    } catch {
      throw new BadRequestException('Invalid tracks payload');
    }

    const tracks = parsed
      .map((track) => ({
        ...track,
        title: track.title?.trim(),
      }))
      .filter((track) => track.title);

    if (!tracks.length) {
      throw new BadRequestException('At least one track is required');
    }

    return tracks;
  }

  private async deleteStorageObject(bucket: string, key: string) {
    try {
      await this.storageService.deleteObject(bucket, key);
    } catch {
      // Keep database deletion reliable even if an object was already removed from S3.
    }
  }

  private splitList(value?: string) {
    return (value || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  private parseOptionalBpm(value?: number | string) {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    const bpm = Number(value);
    if (!Number.isFinite(bpm) || bpm <= 0) {
      throw new BadRequestException('BPM must be a positive number');
    }

    return bpm;
  }

  private buildLibraryOptions(
    releases: Array<{
      artist: string;
      styles: string[];
      tracks: Array<{
        artists: string[];
        key: string | null;
      }>;
    }>,
  ) {
    const styles = new Set<string>();
    const artists = new Set<string>();
    const keys = new Set<string>();

    for (const release of releases) {
      artists.add(release.artist);

      for (const style of release.styles) {
        if (style.trim()) {
          styles.add(style);
        }
      }

      for (const track of release.tracks) {
        if (track.artists.length) {
          track.artists.forEach((artist) => artists.add(artist));
        }
        if (track.key?.trim()) {
          keys.add(track.key);
        }
      }
    }

    return {
      styles: [...styles].sort((a, b) => a.localeCompare(b)),
      artists: [...artists].sort((a, b) => a.localeCompare(b)),
      keys: [...keys].sort((a, b) => a.localeCompare(b)),
    };
  }

  private async getNextManualDiscogsId() {
    const baseId = -Math.floor(Date.now() / 1000);
    let candidate = baseId;

    while (await this.prisma.release.findUnique({ where: { discogsReleaseId: candidate } })) {
      candidate -= 1;
    }

    return candidate;
  }

  private getImageExtension(file: Express.Multer.File) {
    if (file.mimetype === 'image/png') {
      return 'png';
    }

    if (file.mimetype === 'image/webp') {
      return 'webp';
    }

    return 'jpg';
  }

  private async uploadManualCover(releaseId: string, file: Express.Multer.File) {
    const release = await this.prisma.release.findUnique({
      where: {
        id: releaseId,
      },
      include: {
        images: true,
      },
    });

    if (!release) {
      throw new NotFoundException('Release not found');
    }

    await this.uploadReleaseCover(release, file);
  }

  private async uploadReleaseCover(
    release: {
      id: string;
      discogsReleaseId: number;
      coverStorageKey: string | null;
      coverThumbStorageKey: string | null;
      coverMediumStorageKey: string | null;
      images: Array<{ storageKey: string; type: ImageType }>;
    },
    file: Express.Multer.File,
  ) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      throw new BadRequestException('Cover must be JPEG, PNG or WebP');
    }

    const coversBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const safeName =
      sanitizeFilename(file.originalname).replace(/\s+/g, '-').toLowerCase() ||
      `front.${this.getImageExtension(file)}`;
    const token = randomUUID();
    const storageKey = `covers/manual/${release.id}/${token}-${safeName}`;
    const { thumbStorageKey, mediumStorageKey } = await ensureCoverVariants(this.storageService, coversBucket, storageKey, file.buffer);
    const [url, thumbUrl, mediumUrl] = await Promise.all([
      this.storageService.uploadObject({
        bucket: coversBucket,
        key: storageKey,
        body: file.buffer,
        contentType: file.mimetype,
      }),
      this.storageService.getSignedObjectUrl(coversBucket, thumbStorageKey),
      this.storageService.getSignedObjectUrl(coversBucket, mediumStorageKey),
    ]);
    await this.prisma.release.update({
      where: {
        id: release.id,
      },
      data: {
        coverStorageKey: storageKey,
        coverStorageUrl: url,
        coverThumbStorageKey: thumbStorageKey,
        coverThumbStorageUrl: thumbUrl,
        coverMediumStorageKey: mediumStorageKey,
        coverMediumStorageUrl: mediumUrl,
        coverImageUrl: url,
        images: {
          updateMany: { where: { type: ImageType.COVER }, data: { type: ImageType.GALLERY } },
          create: {
            type: ImageType.COVER,
            url: url || '',
            storageKey,
            thumbStorageKey,
            mediumStorageKey,
          },
        },
      },
    });
  }

  private async signReleaseUrls<
    T extends {
      id?: string;
      isMix?: boolean;
      isOriginal?: boolean;
      coverStorageKey?: string | null;
      coverStorageUrl?: string | null;
      coverThumbStorageKey?: string | null;
      coverThumbStorageUrl?: string | null;
      coverMediumStorageKey?: string | null;
      coverMediumStorageUrl?: string | null;
      audioComplete?: boolean;
      images?: Array<{
        storageKey: string;
        url: string;
        type?: ImageType;
        isBackCover?: boolean;
        isSecondFrontCover?: boolean;
        isSecondBackCover?: boolean;
        thumbStorageKey?: string | null;
        mediumStorageKey?: string | null;
      }>;
      tracks: Array<{
        audioFiles: Array<{
          storageKey: string;
          storageUrl: string | null;
          normalizedStorageKey?: string | null;
          normalizedStorageUrl?: string | null;
        }>;
      }>;
    },
  >(
    release: T,
    includeAudioUrls = false,
    includeMixAudioUrls = includeAudioUrls,
  ) {
    const audioBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_AUDIO') || 'audio';
    const coversBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS') || 'covers';
    const signedImages = release.images
      ? await Promise.all(
          release.images.map(async (image) => ({
            ...image,
            url:
              (await this.storageService.getSignedObjectUrl(coversBucket, image.storageKey)) ||
              image.url,
            thumbUrl: image.thumbStorageKey ? await this.storageService.getSignedObjectUrl(coversBucket, image.thumbStorageKey) : null,
            mediumUrl: image.mediumStorageKey ? await this.storageService.getSignedObjectUrl(coversBucket, image.mediumStorageKey) : null,
          })),
        )
      : release.images;
    return {
      ...release,
      ...await signedSideCoverUrls(release.images, key => this.storageService.getSignedObjectUrl(coversBucket, key)),
      audioComplete: release.audioComplete ?? (
        release.tracks.length > 0 && release.tracks.every((track) => track.audioFiles.length > 0)
      ),
      coverStorageUrl:
        release.coverStorageKey
          ? (await this.storageService.getSignedObjectUrl(coversBucket, release.coverStorageKey)) ||
            release.coverStorageUrl
          : release.coverStorageUrl,
      coverThumbStorageUrl:
        release.coverThumbStorageKey
          ? (await this.storageService.getSignedObjectUrl(coversBucket, release.coverThumbStorageKey)) ||
            release.coverThumbStorageUrl
          : release.coverThumbStorageUrl,
      coverMediumStorageUrl:
        release.coverMediumStorageKey
          ? (await this.storageService.getSignedObjectUrl(
              coversBucket,
              release.coverMediumStorageKey,
            )) || release.coverMediumStorageUrl
          : release.coverMediumStorageUrl,
      images: signedImages,
      tracks: await Promise.all(
        release.tracks.map(async (track) => ({
          ...track,
          audioFiles: (release.isOriginal === true || (release.isMix === true ? includeMixAudioUrls : includeAudioUrls))
            ? await Promise.all(
                track.audioFiles.map(async (audioFile) => ({
                  ...audioFile,
                  storageUrl:
                    (await this.storageService.getSignedObjectUrl(
                      audioBucket,
                      audioFile.normalizedStorageKey || audioFile.storageKey,
                    )) ||
                    audioFile.normalizedStorageUrl ||
                    audioFile.storageUrl,
                })),
              )
            : track.audioFiles.map((audioFile) => ({
                ...audioFile,
                storageUrl: null,
                normalizedStorageUrl: null,
                storageKey: null,
                normalizedStorageKey: null,
              })),
        })),
      ),
    };
  }

  private async signTimelineComment<
    T extends {
      user: {
        avatarStorageKey?: string | null;
        avatarStorageUrl?: string | null;
      };
    },
  >(comment: T) {
    const avatarBucket =
      this.configService.get<string>('SELECTEL_S3_BUCKET_AVATARS')?.trim() ||
      this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS')?.trim() ||
      'covers';

    return {
      ...comment,
      user: {
        ...comment.user,
        avatarStorageUrl: comment.user.avatarStorageKey
          ? (await this.storageService.getSignedObjectUrl(avatarBucket, comment.user.avatarStorageKey)) ||
            comment.user.avatarStorageUrl
          : comment.user.avatarStorageUrl,
      },
    };
  }
}
