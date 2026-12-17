-- AlterEnum
ALTER TYPE "BundleType" ADD VALUE 'ANY_ITEM';

-- AlterTable
ALTER TABLE "Bundle" ADD COLUMN     "pageGid" TEXT,
ADD COLUMN     "pageHandle" TEXT,
ADD COLUMN     "tiers" JSONB;

