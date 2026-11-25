import { Body, ConflictException, Controller, Get, Header, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';
import { SaveDjAnalysisDto } from './dto/save-dj-analysis.dto';

const algorithmVersion = 1;
const analysisFields = { audioFileId: true, audioRevision: true, bpm: true, musicalKey: true, offset: true } as const;
type AuthenticatedRequest = { user: { id: string } };

@Controller('audio/dj-analysis')
@UseGuards(AuthGuard)
export class DjAnalysisController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() { user }: AuthenticatedRequest) {
    return this.prisma.djTrackAnalysis.findMany({
      where: { userId: user.id, algorithmVersion },
      select: analysisFields,
    });
  }

  @Put()
  async save(@Req() { user }: AuthenticatedRequest, @Body() body: SaveDjAnalysisDto) {
    const audioRevision = new Date(body.audioRevision);
    const audioFile = await this.prisma.audioFile.findFirst({
      where: { id: body.audioFileId, updatedAt: audioRevision },
      select: { id: true },
    });
    if (!audioFile) throw new ConflictException('Версия аудио изменилась. Открой трек заново.');

    const identity = { userId: user.id, audioFileId: audioFile.id, audioRevision, algorithmVersion };
    const values = { bpm: body.bpm ?? null, musicalKey: body.musicalKey ?? null, offset: body.offset };
    return this.prisma.djTrackAnalysis.upsert({
      where: { userId_audioFileId_audioRevision_algorithmVersion: identity },
      create: { ...identity, ...values },
      update: values,
      select: analysisFields,
    });
  }
}
