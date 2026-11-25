import { IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class SaveDjAnalysisDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  audioFileId!: string;

  @IsISO8601({ strict: true })
  audioRevision!: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(320)
  bpm?: number | null;

  @IsOptional()
  @IsString()
  @Matches(/^[A-G](?:[#b♯♭])?m?$/u)
  musicalKey?: string | null;

  @IsNumber()
  @Min(0)
  @Max(5)
  offset!: number;
}
