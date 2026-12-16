-- Contas a pagar (decisão 80): fornecedores, categorias de despesa, contas, baixas e anexos.
-- Só adiciona tabelas novas — nenhum dado existente é alterado.

-- CreateEnum
CREATE TYPE "public"."PayableStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "public"."PayableGroupKind" AS ENUM ('INSTALLMENT', 'RECURRING');

-- CreateEnum
CREATE TYPE "public"."PaymentMethod" AS ENUM ('PIX', 'BOLETO', 'TRANSFER', 'CASH', 'CARD', 'OTHER');

-- CreateTable
CREATE TABLE "public"."Supplier" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "document" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "paymentInfo" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ExpenseCategory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Payable" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierId" TEXT,
    "categoryId" TEXT,
    "eventId" TEXT,
    "description" TEXT NOT NULL,
    "documentNumber" TEXT,
    "barcode" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "issueDate" DATE,
    "dueDate" DATE NOT NULL,
    "competence" TEXT,
    "notes" TEXT,
    "status" "public"."PayableStatus" NOT NULL DEFAULT 'OPEN',
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "groupId" TEXT,
    "groupKind" "public"."PayableGroupKind",
    "groupIndex" INTEGER,
    "groupCount" INTEGER,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayablePayment" (
    "id" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "interest" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paidAt" DATE NOT NULL,
    "method" "public"."PaymentMethod" NOT NULL DEFAULT 'PIX',
    "notes" TEXT,
    "proofKey" TEXT,
    "proofUrl" TEXT,
    "proofName" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),
    "reversedByUserId" TEXT,
    "reverseReason" TEXT,

    CONSTRAINT "PayablePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayableFile" (
    "id" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT,
    "uploadedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Supplier_organizationId_name_idx" ON "public"."Supplier"("organizationId", "name");

-- CreateIndex
CREATE INDEX "ExpenseCategory_organizationId_idx" ON "public"."ExpenseCategory"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_organizationId_name_key" ON "public"."ExpenseCategory"("organizationId", "name");

-- CreateIndex
CREATE INDEX "Payable_organizationId_dueDate_idx" ON "public"."Payable"("organizationId", "dueDate");

-- CreateIndex
CREATE INDEX "Payable_organizationId_status_idx" ON "public"."Payable"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Payable_supplierId_idx" ON "public"."Payable"("supplierId");

-- CreateIndex
CREATE INDEX "Payable_categoryId_idx" ON "public"."Payable"("categoryId");

-- CreateIndex
CREATE INDEX "Payable_eventId_idx" ON "public"."Payable"("eventId");

-- CreateIndex
CREATE INDEX "Payable_groupId_idx" ON "public"."Payable"("groupId");

-- CreateIndex
CREATE INDEX "PayablePayment_payableId_idx" ON "public"."PayablePayment"("payableId");

-- CreateIndex
CREATE INDEX "PayableFile_payableId_idx" ON "public"."PayableFile"("payableId");

-- AddForeignKey
ALTER TABLE "public"."Supplier" ADD CONSTRAINT "Supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payable" ADD CONSTRAINT "Payable_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payable" ADD CONSTRAINT "Payable_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "public"."Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payable" ADD CONSTRAINT "Payable_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "public"."ExpenseCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payable" ADD CONSTRAINT "Payable_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayablePayment" ADD CONSTRAINT "PayablePayment_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "public"."Payable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayableFile" ADD CONSTRAINT "PayableFile_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "public"."Payable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
