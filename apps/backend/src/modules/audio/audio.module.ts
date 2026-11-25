import { Module } from '@nestjs/common';
import { AudioController } from './audio.controller';
import { AudioService } from './audio.service';
import { DjAnalysisController } from './dj-analysis.controller';

@Module({
  controllers: [AudioController, DjAnalysisController],
  providers: [AudioService],
  exports: [AudioService],
})
export class AudioModule {}
