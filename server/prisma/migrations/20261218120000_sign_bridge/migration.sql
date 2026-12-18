-- AlterTable
ALTER TABLE "User" ADD COLUMN     "signMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "signLanguage" TEXT NOT NULL DEFAULT 'ase';
