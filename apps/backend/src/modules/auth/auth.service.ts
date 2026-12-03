import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User, UserRole } from '@prisma/client';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'crypto';
import { promisify } from 'util';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { TwoFactorService } from './two-factor.service';

const scrypt = promisify(scryptCallback);
export const SESSION_COOKIE_NAME = 'vinyl_session';
const REGISTRATION_INVITE_REQUIRED_SETTING = 'registrationInviteRequired';
const SITE_DESIGN_SETTING = 'siteDesign';
const DJ_SETTING_KEYS = ['allowGuestDj', 'djAutoKeyLock', 'djAutoGain', 'djAutoGainStrength'] as const;

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

type CookieResponse = {
  cookie: (name: string, value: string, options: Record<string, unknown>) => void;
  clearCookie: (name: string, options: Record<string, unknown>) => void;
};

type CookieRequest = {
  headers?: {
    cookie?: string;
  };
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly storageService: StorageService,
    private readonly twoFactorService: TwoFactorService,
  ) {}

  async register(input: {
    email: string;
    password: string;
    displayName: string;
    inviteCode?: string;
    privacyConsent: boolean;
  }, response?: CookieResponse) {
    const authSettings = await this.getAuthSettings();
    const userInviteCode = this.configService.get<string>('REGISTRATION_INVITE_CODE');
    const adminInviteCode = this.configService.get<string>('REGISTRATION_INVITE_CODE_ADMIN');
    const normalizedInviteCode = input.inviteCode?.trim();
    const matchedAdminCode = Boolean(adminInviteCode && normalizedInviteCode === adminInviteCode);
    const hasInviteCode = Boolean(normalizedInviteCode);
    const matchedUserCode = Boolean(userInviteCode && normalizedInviteCode === userInviteCode);

    if (authSettings.registrationInviteRequired && !matchedAdminCode && !matchedUserCode) {
      throw new BadRequestException('Invalid invite code');
    }

    if (!authSettings.registrationInviteRequired && hasInviteCode && !matchedAdminCode && !matchedUserCode) {
      throw new BadRequestException('Invalid invite code');
    }

    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!email || !displayName || input.password.length < 8 || input.privacyConsent !== true) {
      throw new BadRequestException('Email, name and password with 8+ characters are required');
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new BadRequestException('User already exists');
    }

    const user = await this.prisma.user.create({
      data: {
        email,
        displayName,
        passwordHash: await this.hashPassword(input.password),
        privacyConsentAt: new Date(),
        privacyPolicyVersion: 'policy:2026-10-22;consent:2026-10-22',
        role: matchedAdminCode ? UserRole.ADMIN : UserRole.USER,
      },
    });

    if (response) {
      const token = await this.createSession(user.id);
      this.setSessionCookie(response, token);
    }

    return this.signAvatarUrl(this.toPublicUser(user));
  }

  async getAuthSettings() {
    const [registrationSetting, designSetting, playbackSetting, guestMixSetting,waveSetting,spinSetting,shuffleSetting,sensitivitySetting,adminTrackDownloadsEnabled,djRows] = await Promise.all([
      this.prisma.appSetting.findUnique({ where: { key: REGISTRATION_INVITE_REQUIRED_SETTING } }),
      this.prisma.appSetting.findUnique({ where: { key: SITE_DESIGN_SETTING } }),
      this.prisma.appSetting.findUnique({ where: { key: 'playbackRequiresRegistration' } }),
      this.prisma.appSetting.findUnique({ where: { key: 'allowGuestMixPlayback' } }),
      this.prisma.appSetting.findUnique({ where: { key: 'shelfWaveEnabled' } }),
      this.prisma.appSetting.findUnique({ where: { key: 'shelfSpinEnabled' } }),
      this.prisma.appSetting.findUnique({ where: { key: 'shelfShuffleEnabled' } }),
      this.prisma.appSetting.findUnique({ where: { key: 'shelfShakeSensitivity' } }),
      this.areAdminTrackDownloadsEnabled(),
      this.prisma.appSetting.findMany({ where: { key: { in: [...DJ_SETTING_KEYS] } } }),
    ]);
    const dj = new Map(djRows.map(({ key, value }) => [key, value]));
    const djGainStrength = dj.get('djAutoGainStrength');

    return {
      registrationInviteRequired: registrationSetting?.value === true,
      playbackRequiresRegistration: playbackSetting?.value !== false,
      allowGuestMixPlayback: guestMixSetting?.value === true,
      adminTrackDownloadsEnabled,
      allowGuestDj: dj.get('allowGuestDj') === true,
      djAutoKeyLock: dj.get('djAutoKeyLock') === true,
      djAutoGain: dj.get('djAutoGain') !== false,
      djAutoGainStrength: isPercent(djGainStrength) ? djGainStrength : 100,
      shelfWaveEnabled:waveSetting?.value!==false,
      shelfSpinEnabled:spinSetting?.value!==false,
      shelfShuffleEnabled:shuffleSetting?.value!==false,
      shelfShakeSensitivity:typeof sensitivitySetting?.value==='number'&&Number.isInteger(sensitivitySetting.value)&&sensitivitySetting.value>=0&&sensitivitySetting.value<=100?sensitivitySetting.value:50,
      siteDesign: designSetting?.value === 'shelf' ? 'shelf' as const : 'classic' as const,
    };
  }

  async areAdminTrackDownloadsEnabled() {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'adminTrackDownloadsEnabled' } });
    return setting?.value === true;
  }

  async passwordChangePolicy(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Authentication required');
    const [settings, factor] = await Promise.all([this.getAuthSettings(), this.twoFactorService.status(userId)]);
    const admin = user.role === UserRole.ADMIN;
    return { admin, inviteRequired: admin || settings.registrationInviteRequired,
      inviteConfigured: Boolean(this.configService.get<string>(admin ? 'REGISTRATION_INVITE_CODE_ADMIN' : 'REGISTRATION_INVITE_CODE')),
      twoFactorRequired: admin || factor.enabled, twoFactorEnabled: factor.enabled };
  }

  async changePassword(userId: string, input: { currentPassword: string; newPassword: string; code?: string; inviteCode?: string }, response: CookieResponse) {
    if (typeof input.currentPassword !== 'string' || !input.currentPassword || input.currentPassword.length > 1024 || typeof input.newPassword !== 'string' || input.newPassword.length < 8 || input.newPassword.length > 1024) throw new BadRequestException('Password must contain 8 to 1024 characters');
    const { token } = await this.twoFactorService.changePassword(userId, input.currentPassword, await this.hashPassword(input.newPassword), input.code, async user => {
      const required = user.role === UserRole.ADMIN || (await this.getAuthSettings()).registrationInviteRequired;
      if (!required) return;
      const expected = this.configService.get<string>(user.role === UserRole.ADMIN ? 'REGISTRATION_INVITE_CODE_ADMIN' : 'REGISTRATION_INVITE_CODE');
      if (!expected) throw new BadRequestException('INVITE_CODE_UNAVAILABLE');
      const candidate = createHash('sha256').update(input.inviteCode?.trim() || '').digest();
      const actual = createHash('sha256').update(expected).digest();
      if (!timingSafeEqual(candidate, actual)) throw new UnauthorizedException('INVITE_CODE_INVALID');
    });
    this.setSessionCookie(response, token);
    return { success: true };
  }

  async updateProfile(userId: string, input: { displayName?: string; email?: never }) {
    if (input.email !== undefined) throw new BadRequestException('Email is the login and cannot be changed');
    const displayName = input.displayName?.trim();
    if (displayName !== undefined && (!displayName || displayName.length > 80)) throw new BadRequestException('Name must contain 1 to 80 characters');
    const result = await this.twoFactorService.updateProfile(userId, { displayName });
    return this.signAvatarUrl(this.toPublicUser(result.user));
  }

  async getSiteSettings() {
    const settings = await this.getAuthSettings();
    const { allowGuestDj, djAutoKeyLock, djAutoGain, djAutoGainStrength } = settings;
    return { siteDesign: settings.siteDesign, playbackRequiresRegistration: settings.playbackRequiresRegistration, allowGuestMixPlayback: settings.allowGuestMixPlayback, adminTrackDownloadsEnabled: settings.adminTrackDownloadsEnabled, registrationInviteRequired: settings.registrationInviteRequired,shelfWaveEnabled:settings.shelfWaveEnabled,shelfSpinEnabled:settings.shelfSpinEnabled,shelfShuffleEnabled:settings.shelfShuffleEnabled,shelfShakeSensitivity:settings.shelfShakeSensitivity,allowGuestDj,djAutoKeyLock,djAutoGain,djAutoGainStrength };
  }

  async updateAuthSettings(input: {
    allowGuestDj?: boolean;
    djAutoKeyLock?: boolean;
    djAutoGain?: boolean;
    djAutoGainStrength?: number;
    shelfWaveEnabled?:boolean;
    shelfSpinEnabled?:boolean;
    shelfShuffleEnabled?:boolean;
    shelfShakeSensitivity?:number;
    registrationInviteRequired?: boolean;
    playbackRequiresRegistration?: boolean;
    allowGuestMixPlayback?: boolean;
    adminTrackDownloadsEnabled?: boolean;
    siteDesign?: 'classic' | 'shelf';
  }) {
    if (typeof input.registrationInviteRequired === 'boolean') {
      await this.prisma.appSetting.upsert({
        where: { key: REGISTRATION_INVITE_REQUIRED_SETTING },
        create: {
          key: REGISTRATION_INVITE_REQUIRED_SETTING,
          value: input.registrationInviteRequired,
        },
        update: {
          value: input.registrationInviteRequired,
        },
      });
    }

    if (typeof input.playbackRequiresRegistration === 'boolean') {
      await this.prisma.appSetting.upsert({
        where: { key: 'playbackRequiresRegistration' },
        create: { key: 'playbackRequiresRegistration', value: input.playbackRequiresRegistration },
        update: { value: input.playbackRequiresRegistration },
      });
    }

    if (typeof input.allowGuestMixPlayback === 'boolean') {
      await this.prisma.appSetting.upsert({
        where: { key: 'allowGuestMixPlayback' },
        create: { key: 'allowGuestMixPlayback', value: input.allowGuestMixPlayback },
        update: { value: input.allowGuestMixPlayback },
      });
    }

    if (input.siteDesign === 'classic' || input.siteDesign === 'shelf') {
      await this.prisma.appSetting.upsert({
        where: { key: SITE_DESIGN_SETTING },
        create: { key: SITE_DESIGN_SETTING, value: input.siteDesign },
        update: { value: input.siteDesign },
      });
    }

    for(const key of ['shelfWaveEnabled','shelfSpinEnabled','shelfShuffleEnabled','adminTrackDownloadsEnabled'] as const){
      const value=input[key];
      if(typeof value==='boolean')await this.prisma.appSetting.upsert({where:{key},create:{key,value},update:{value}});
    }
    const sensitivity=input.shelfShakeSensitivity;
    if(isPercent(sensitivity)){
      const key='shelfShakeSensitivity';
      await this.prisma.appSetting.upsert({where:{key},create:{key,value:sensitivity},update:{value:sensitivity}});
    }
    const djUpdates = DJ_SETTING_KEYS.flatMap(key => {
      const value = input[key];
      if (key === 'djAutoGainStrength' ? !isPercent(value) : typeof value !== 'boolean') return [];
      if (value === undefined) return [];
      return [this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } })];
    });
    if (djUpdates.length) await this.prisma.$transaction(djUpdates);
    return this.getAuthSettings();
  }

  async login(input: { email: string; password: string; code?: string }, response: CookieResponse) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || !(await this.verifyPassword(input.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const { token } = await this.twoFactorService.login(user, input.code);
    this.setSessionCookie(response, token);
    return this.signAvatarUrl(this.toPublicUser(user));
  }

  async logout(request: CookieRequest, response: CookieResponse) {
    const token = this.readSessionToken(request);
    if (token) {
      await this.prisma.session.deleteMany({
        where: {
          tokenHash: this.hashToken(token),
        },
      });
    }

    response.clearCookie(SESSION_COOKIE_NAME, this.getCookieOptions());
    return { ok: true };
  }

  async getUserFromRequest(request: CookieRequest) {
    const token = this.readSessionToken(request);
    if (!token) {
      return null;
    }

    const session = await this.prisma.session.findUnique({
      where: {
        tokenHash: this.hashToken(token),
      },
      include: {
        user: true,
      },
    });

    if (!session || session.expiresAt < new Date()) {
      if (session) {
        await this.prisma.session.delete({ where: { id: session.id } });
      }
      return null;
    }

    return session.user;
  }

  async me(request: CookieRequest) {
    const user = await this.getUserFromRequest(request);
    return user ? this.signAvatarUrl(this.toPublicUser(user)) : null;
  }

  async stats(user: User) {
    const collectionUserId = user.role === UserRole.ADMIN ? 'default-user' : user.id;
    const [releasesCount, mixesCount, tracksCount, playlistsCount] = await Promise.all([
      this.prisma.collectionItem.count({
        where: {
          userId: collectionUserId,
          release: { isMix: false },
        },
      }),
      this.prisma.collectionItem.count({
        where: {
          userId: collectionUserId,
          release: { isMix: true, isOriginal: false },
        },
      }),
      this.prisma.track.count({
        where: {
          release: {
            collectionItems: {
              some: {
                userId: collectionUserId,
              },
            },
          },
        },
      }),
      this.prisma.playlist.count({
        where: {
          userId: user.id,
        },
      }),
    ]);

    return {
      releasesCount,
      mixesCount,
      tracksCount,
      playlistsCount,
    };
  }

  async uploadAvatar(user: User, file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Avatar file is required');
    }

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      throw new BadRequestException('Avatar must be jpeg, png or webp');
    }

    const bucket = this.getAvatarBucket();
    const previousStorageKey = user.avatarStorageKey;
    const storageKey = this.storageService.getAvatarKey(user.id);
    const body = await sharp(file.buffer)
      .rotate()
      .resize(512, 512, { fit: 'cover' })
      .webp({ quality: 84 })
      .toBuffer();
    const avatarStorageUrl = await this.storageService.uploadObject({
      bucket,
      key: storageKey,
      body,
      contentType: 'image/webp',
    });

    const updatedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        avatarStorageKey: storageKey,
        avatarStorageUrl,
      },
    });

    if (previousStorageKey && previousStorageKey !== storageKey) {
      try {
        await this.storageService.deleteObject(bucket, previousStorageKey);
      } catch {
        // Ignore stale avatar cleanup errors.
      }
    }

    return this.signAvatarUrl(this.toPublicUser(updatedUser));
  }

  async signAvatarUrl<T extends { avatarStorageKey?: string | null; avatarStorageUrl?: string | null }>(
    user: T,
  ) {
    const bucket = this.getAvatarBucket();
    return {
      ...user,
      avatarStorageUrl: user.avatarStorageKey
        ? (await this.storageService.getSignedObjectUrl(bucket, user.avatarStorageKey)) ||
          user.avatarStorageUrl
        : user.avatarStorageUrl,
    };
  }

  toPublicUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      discogsUsername: user.discogsUsername,
      role: user.role,
      avatarStorageKey: user.avatarStorageKey,
      avatarStorageUrl: user.avatarStorageUrl,
      createdAt: user.createdAt,
    };
  }

  private async hashPassword(password: string) {
    const salt = randomBytes(16).toString('hex');
    const hash = (await scrypt(password, salt, 64)) as Buffer;
    return `${salt}:${hash.toString('hex')}`;
  }

  private async verifyPassword(password: string, storedHash: string) {
    const [salt, hash] = storedHash.split(':');
    if (!salt || !hash) {
      return false;
    }

    const candidate = (await scrypt(password, salt, 64)) as Buffer;
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && timingSafeEqual(expected, candidate);
  }

  private async createSession(userId: string) {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);
    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: this.hashToken(token),
        expiresAt,
      },
    });
    return token;
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  setSessionCookie(response: CookieResponse, token: string) {
    response.cookie(SESSION_COOKIE_NAME, token, this.getCookieOptions());
  }

  private getAvatarBucket() {
    const avatarBucket = this.configService.get<string>('SELECTEL_S3_BUCKET_AVATARS')?.trim();
    if (avatarBucket) {
      return avatarBucket;
    }

    return this.configService.get<string>('SELECTEL_S3_BUCKET_COVERS')?.trim() || 'covers';
  }

  private getCookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.configService.get<string>('NODE_ENV') === 'production',
      path: '/',
      maxAge: 1000 * 60 * 60 * 24 * 30,
    };
  }

  private readSessionToken(request: CookieRequest) {
    const rawCookie = request.headers?.cookie;
    if (!rawCookie) {
      return null;
    }

    return (
      rawCookie
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
        ?.split('=')
        .slice(1)
        .join('=') || null
    );
  }
}
