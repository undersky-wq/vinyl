CREATE TABLE "DjTrackAnalysis" (
    "userId" TEXT NOT NULL,
    "audioFileId" TEXT NOT NULL,
    "audioRevision" TIMESTAMP(3) NOT NULL,
    "algorithmVersion" INTEGER NOT NULL,
    "bpm" DOUBLE PRECISION,
    "musicalKey" TEXT,
    "offset" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "DjTrackAnalysis_pkey" PRIMARY KEY ("userId", "audioFileId", "audioRevision", "algorithmVersion")
);

CREATE INDEX "DjTrackAnalysis_audioFileId_idx" ON "DjTrackAnalysis"("audioFileId");
ALTER TABLE "DjTrackAnalysis" ADD CONSTRAINT "DjTrackAnalysis_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DjTrackAnalysis" ADD CONSTRAINT "DjTrackAnalysis_audioFileId_fkey" FOREIGN KEY ("audioFileId") REFERENCES "AudioFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
