-- DropForeignKey
ALTER TABLE "QueueTicket" DROP CONSTRAINT "QueueTicket_customerId_fkey";

-- AlterTable
ALTER TABLE "QueueTicket" ALTER COLUMN "customerId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "QueueTicket" ADD CONSTRAINT "QueueTicket_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
