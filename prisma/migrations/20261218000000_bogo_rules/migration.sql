-- CreateTable
CREATE TABLE "BogoRule" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "title" TEXT,
    "buyType" "TargetType" NOT NULL,
    "buyGids" TEXT[],
    "buyQty" INTEGER NOT NULL,
    "getType" TEXT NOT NULL,
    "getGids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "getQty" INTEGER NOT NULL,
    "percentOff" INTEGER NOT NULL,
    "status" "RuleStatus" NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BogoRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BogoRule_shopId_status_idx" ON "BogoRule"("shopId", "status");

-- AddForeignKey
ALTER TABLE "BogoRule" ADD CONSTRAINT "BogoRule_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
