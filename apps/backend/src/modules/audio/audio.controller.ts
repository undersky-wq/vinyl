import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { AudioService } from './audio.service';
import { UploadAudioBodyDto } from './dto/upload-audio.dto';
import { AdminGuard } from '../auth/auth.guards';
import { AuthService } from '../auth/auth.service';

const MAX_AUDIO_UPLOAD_BYTES = 500 * 1024 * 1024;

@Controller('audio')
export class AudioController {
  constructor(private readonly audioService: AudioService, private readonly authService: AuthService) {}

  @Get('dj-track/:audioFileId')
  @Header('Cache-Control', 'private, no-store')
  async streamDjTrack(
    @Param('audioFileId') audioFileId: string,
    @Query('revision') revision: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const user = await this.authService.getUserFromRequest(request);
    const guestSettings = user ? undefined : await this.authService.getAuthSettings();
    if (!user && guestSettings?.allowGuestDj !== true) throw new UnauthorizedException('Authentication required');
    const { stream, mimeType } = await this.audioService.openDjTrack(audioFileId, revision, guestSettings);
    response.setHeader('Content-Type', mimeType);
    if (request.method === 'HEAD' || response.destroyed) {
      stream.destroy();
      if (!response.destroyed) response.end();
      return;
    }
    try {
      await pipeline(stream, response);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
    }
  }

  @Post('upload')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: MAX_AUDIO_UPLOAD_BYTES,
      },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: UploadAudioBodyDto,
  ) {
    if (!file) {
      throw new BadRequestException('Файл обязателен');
    }

    return this.audioService.uploadAudio(file, body);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  remove(@Param('id') id: string) {
    return this.audioService.deleteAudio(id);
  }

  @Post('tracks/:trackId/source-search/:source')
  @UseGuards(AdminGuard)
  findSourceMatches(@Param('trackId') trackId: string, @Param('source') source: string) {
    return this.audioService.findSourceMatches(trackId, source);
  }

  @Post('tracks/:trackId/source-import/:matchId')
  @UseGuards(AdminGuard)
  importSourceMatch(@Param('trackId') trackId: string, @Param('matchId') matchId: string) {
    return this.audioService.startSourceImport(trackId, matchId);
  }

  @Get('tracks/:trackId/source-import/:jobId')
  @UseGuards(AdminGuard)
  sourceImportStatus(@Param('trackId') trackId: string, @Param('jobId') jobId: string) {
    return this.audioService.getSourceImportStatus(trackId, jobId);
  }

  @Post('backfill-durations')
  @UseGuards(AdminGuard)
  backfillDurations() {
    return this.audioService.backfillDurations();
  }

  @Post('backfill-durations/start')
  @UseGuards(AdminGuard)
  startBackfillDurations() {
    return this.audioService.startBackfillDurations();
  }

  @Get('backfill-durations/status')
  @UseGuards(AdminGuard)
  backfillDurationsStatus() {
    return this.audioService.getBackfillDurationsStatus();
  }

  @Post('normalize/start')
  @UseGuards(AdminGuard)
  startNormalizeAudio() {
    return this.audioService.startNormalizeAudio();
  }

  @Post('normalize/clear')
  @UseGuards(AdminGuard)
  clearNormalizeAudio() {
    return this.audioService.clearNormalizedAudioFiles();
  }

  @Get('normalize/status')
  @UseGuards(AdminGuard)
  normalizeAudioStatus() {
    return this.audioService.getNormalizeAudioStatus();
  }
}
