import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  Body,
  UploadedFiles,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UserRole } from '@prisma/client';
import { AdminGuard, AuthGuard } from '../auth/auth.guards';
import { AuthService } from '../auth/auth.service';
import { CreateReleaseTrackDto } from './dto/create-release-track.dto';
import { CreateManualReleaseDto } from './dto/create-manual-release.dto';
import { CreateTimelineCommentDto } from './dto/create-timeline-comment.dto';
import { QueryReleasesDto } from './dto/query-releases.dto';
import { UpdateTimelineCommentDto } from './dto/update-timeline-comment.dto';
import { UpdateReleaseMetadataDto } from './dto/update-release-metadata.dto';
import { UpdateReleaseStylesDto } from './dto/update-release-styles.dto';
import { UpdateTrackMetadataDto } from './dto/update-track-metadata.dto';
import { ReleasesService } from './releases.service';
import { CoverMaintenanceService } from './cover-maintenance.service';
import { SelectReleaseCoverDto } from './dto/select-release-cover.dto';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';

const MAX_AUDIO_UPLOAD_BYTES = 500 * 1024 * 1024;

@Controller('releases')
export class ReleasesController {
  constructor(
    private readonly releasesService: ReleasesService,
    private readonly authService: AuthService,
    private readonly coverMaintenance: CoverMaintenanceService,
  ) {}

  @Get()
  async findAll(@Req() request: any, @Query() query: QueryReleasesDto) {
    const user = await this.authService.getUserFromRequest(request);
    const settings = await this.authService.getAuthSettings();
    return this.releasesService.findAll(query, Boolean(user) || !settings.playbackRequiresRegistration, Boolean(user) || settings.allowGuestMixPlayback);
  }

  @Get('styles')
  async findStyles(@Query() query: QueryReleasesDto) {
    return this.releasesService.findStyles(query);
  }

  @Get('library-feed')
  async findLibraryFeed(@Req() request: any, @Query() query: QueryReleasesDto) {
    const user = await this.authService.getUserFromRequest(request);
    const settings = await this.authService.getAuthSettings();
    return this.releasesService.findLibraryFeed(query, Boolean(user) || !settings.playbackRequiresRegistration, Boolean(user) || settings.allowGuestMixPlayback);
  }

  @Get('library-queue')
  async findLibraryQueue(@Req() request: any, @Query() query: QueryReleasesDto) {
    const user = await this.authService.getUserFromRequest(request);
    const settings = await this.authService.getAuthSettings();
    return this.releasesService.findLibraryQueue(query, Boolean(user) || !settings.playbackRequiresRegistration, Boolean(user) || settings.allowGuestMixPlayback);
  }

  @Get('suggestions')
  async findSearchSuggestions(@Query() query: QueryReleasesDto) {
    return this.releasesService.findSearchSuggestions(query);
  }

  @Post('manual')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: memoryStorage(),
      limits: {
        fileSize: MAX_AUDIO_UPLOAD_BYTES,
        files: 24,
      },
    }),
  )
  async createManual(
    @Req() request: any,
    @Body() body: CreateManualReleaseDto,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    if (!body.artist?.trim() || !body.title?.trim()) {
      throw new BadRequestException('Artist and release title are required');
    }

    return this.releasesService.createManualRelease(request.user, body, files || []);
  }

  @Get('covers/maintenance/status')
  @UseGuards(AdminGuard)
  coverMaintenanceStatus() {
    return this.coverMaintenance.status();
  }

  @Post('covers/maintenance/check')
  @UseGuards(AdminGuard)
  checkCoverFormats() {
    return this.coverMaintenance.start('check');
  }

  @Post('covers/maintenance/convert')
  @UseGuards(AdminGuard)
  convertCoverFormats() {
    return this.coverMaintenance.start('convert');
  }

  @Get(':id')
  async findOne(@Req() request: any, @Param('id') id: string) {
    const user = await this.authService.getUserFromRequest(request);
    const settings = await this.authService.getAuthSettings();
    return this.releasesService.findOne(id, Boolean(user) || !settings.playbackRequiresRegistration, Boolean(user) || settings.allowGuestMixPlayback);
  }

  @Get(':id/engagement')
  engagement(@Param('id') id: string) {
    return this.releasesService.getMusicEngagement(id);
  }

  @Get(':id/tracks/:trackId/download')
  @UseGuards(AuthGuard)
  async downloadMusic(@Param('id') id: string, @Param('trackId') trackId: string, @Req() request: any, @Res() response: Response) {
    const allowCollectionTracks = request.user.role === UserRole.ADMIN && await this.authService.areAdminTrackDownloadsEnabled();
    const file = await this.releasesService.openMusicDownload(id, trackId, request.user.id, {
      count: request.method !== 'HEAD',
      allowCollectionTracks,
    });
    response.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    response.setHeader('Content-Disposition', `attachment; filename="music${file.filename.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.mp3'}"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16))}`);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'HEAD') { file.stream.destroy(); response.end(); return; }
    await pipeline(file.stream, response);
  }

  @Post(':id/plays')
  async recordPlay(@Param('id') id: string, @Body() body: { sessionId?: string }, @Req() request: any) {
    if (typeof body.sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.sessionId)) {
      throw new BadRequestException('Invalid playback session');
    }
    const user = await this.authService.getUserFromRequest(request);
    return this.releasesService.recordMusicPlay(id, body.sessionId, user?.id);
  }

  @Post(':id/copies')
  async recordLinkCopy(@Param('id') id: string, @Body() body: { requestId?: string }, @Req() request: any) {
    if (typeof body.requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.requestId)) {
      throw new BadRequestException('Invalid copy request');
    }
    const user = await this.authService.getUserFromRequest(request);
    return this.releasesService.recordMusicLinkCopy(id, body.requestId, user?.id);
  }

  @Get(':id/comments')
  async findTimelineComments(@Param('id') id: string, @Req() request: any) {
    const user = await this.authService.getUserFromRequest(request);
    return this.releasesService.findTimelineComments(id, user?.id);
  }

  @Post(':id/comments/:commentId/like')
  @UseGuards(AuthGuard)
  async likeTimelineComment(@Param('id') id: string, @Param('commentId') commentId: string, @Req() request: any) {
    return this.releasesService.setTimelineCommentLike(id, commentId, request.user.id, true);
  }

  @Delete(':id/comments/:commentId/like')
  @UseGuards(AuthGuard)
  async unlikeTimelineComment(@Param('id') id: string, @Param('commentId') commentId: string, @Req() request: any) {
    return this.releasesService.setTimelineCommentLike(id, commentId, request.user.id, false);
  }

  @Post(':id/comments')
  @UseGuards(AuthGuard)
  async createTimelineComment(
    @Req() request: any,
    @Param('id') id: string,
    @Body() dto: CreateTimelineCommentDto,
  ) {
    return this.releasesService.createTimelineComment(id, request.user, dto);
  }

  @Patch(':id/comments/:commentId')
  @UseGuards(AuthGuard)
  async updateTimelineComment(
    @Req() request: any,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: UpdateTimelineCommentDto,
  ) {
    return this.releasesService.updateTimelineComment(id, commentId, request.user, dto);
  }

  @Delete(':id/comments/:commentId')
  @UseGuards(AuthGuard)
  async deleteTimelineComment(
    @Req() request: any,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    return this.releasesService.deleteTimelineComment(id, commentId, request.user);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  async deleteRelease(@Param('id') id: string) {
    return this.releasesService.deleteRelease(id);
  }

  @Delete(':id/cover')
  @UseGuards(AdminGuard)
  async removeCover(@Param('id') id: string) {
    return this.releasesService.removeCover(id);
  }

  @Post(':id/cover')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 20 * 1024 * 1024,
      },
    }),
  )
  async uploadCover(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.releasesService.uploadCover(id, file);
  }

  @Delete(':id/back-cover')
  @UseGuards(AdminGuard)
  async removeBackCover(@Param('id') id: string, @Query('side') side?: string) {
    return this.releasesService.removeBackCover(id, side);
  }

  @Post(':id/cover-selection')
  @UseGuards(AdminGuard)
  async selectCover(@Param('id') id: string, @Body() dto: SelectReleaseCoverDto) {
    return this.releasesService.selectCover(id, dto.imageId, dto.side);
  }

  @Delete(':id/images/:imageId')
  @UseGuards(AdminGuard)
  async deleteGalleryImage(@Param('id') id: string, @Param('imageId') imageId: string, @Query('detach') detach?: string) {
    return this.releasesService.deleteGalleryImage(id, imageId, detach === 'true');
  }

  @Get(':id/images/:imageId/file')
  @UseGuards(AdminGuard)
  async imageFile(@Param('id') id: string, @Param('imageId') imageId: string, @Res() response: Response) {
    const file = await this.releasesService.readGalleryImage(id, imageId);
    response.setHeader('Cache-Control', 'private, no-store');
    response.type(file.mime).send(file.buffer);
  }

  @Post(':id/images/:imageId/copy')
  @UseGuards(AdminGuard)
  copyImage(@Param('id') id: string, @Param('imageId') imageId: string) {
    return this.releasesService.copyGalleryImage(id, imageId);
  }

  @Post(':id/images')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }))
  addImage(@Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    return this.releasesService.saveGalleryImage(id, file);
  }

  @Patch(':id/images/:imageId')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }))
  editImage(@Param('id') id: string, @Param('imageId') imageId: string, @UploadedFile() file: Express.Multer.File) {
    return this.releasesService.saveGalleryImage(id, file, imageId);
  }

  @Post(':id/back-cover')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 20 * 1024 * 1024,
      },
    }),
  )
  async uploadBackCover(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Query('side') side?: string,
  ) {
    return this.releasesService.uploadBackCover(id, file, side);
  }

  @Patch(':id/styles')
  @UseGuards(AdminGuard)
  async updateReleaseStyles(
    @Param('id') id: string,
    @Body() dto: UpdateReleaseStylesDto,
  ) {
    return this.releasesService.updateReleaseStyles(id, dto.styles);
  }

  @Patch(':id/metadata')
  @UseGuards(AdminGuard)
  async updateReleaseMetadata(
    @Param('id') id: string,
    @Body() dto: UpdateReleaseMetadataDto,
  ) {
    return this.releasesService.updateReleaseMetadata(id, dto);
  }

  @Patch('tracks/:trackId/metadata')
  @UseGuards(AdminGuard)
  async updateTrackMetadata(
    @Param('trackId') trackId: string,
    @Body() dto: UpdateTrackMetadataDto,
  ) {
    return this.releasesService.updateTrackMetadata(trackId, dto);
  }

  @Post(':id/tracks')
  @UseGuards(AdminGuard)
  async createTrack(
    @Param('id') id: string,
    @Body() dto: CreateReleaseTrackDto,
  ) {
    return this.releasesService.createTrack(id, dto);
  }

  @Delete('tracks/:trackId')
  @UseGuards(AdminGuard)
  async deleteTrack(@Param('trackId') trackId: string) {
    return this.releasesService.deleteTrack(trackId);
  }
}
