-- AlterTable
ALTER TABLE "ProblemLog" ADD COLUMN     "hideTopicsUntilSolved" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "perceivedDifficulty" DROP NOT NULL,
ALTER COLUMN "perceivedDifficulty" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ProposedProblem" ADD COLUMN     "hideTopicsUntilSolved" BOOLEAN NOT NULL DEFAULT false;
