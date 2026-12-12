import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth";
import { SYSTEM_ACCOUNTS } from "../src/lib/accounting";
import { ADMIN_DEFAULT_PERMISSIONS, STAFF_DEFAULT_PERMISSIONS } from "../src/lib/permissions";
import { isSupabaseConfigured, upsertSupabaseAuthUser } from "../src/lib/supabase";

const prisma = new PrismaClient();

const DEFAULT_MATERIAL_CATEGORIES = [
  { name: "Fabric", isFabric: true, isDefault: true },
  { name: "Thread", isFabric: false, isDefault: true },
  { name: "Buttons", isFabric: false, isDefault: true },
  { name: "Lace", isFabric: false, isDefault: true },
  { name: "Elastic", isFabric: false, isDefault: true },
  { name: "Lining", isFabric: true, isDefault: true },
  { name: "Zippers", isFabric: false, isDefault: true },
  { name: "Labels", isFabric: false, isDefault: true },
  { name: "Packaging materials", isFabric: false, isDefault: true },
  { name: "Other accessories", isFabric: false, isDefault: true },
];

const DEFAULT_UNITS = [
  { code: "METER", name: "Meter", isDefault: true },
  { code: "KG", name: "Kg", isDefault: true },
  { code: "ROLL", name: "Roll", isDefault: true },
  { code: "PIECE", name: "Piece", isDefault: true },
  { code: "PACKET", name: "Packet", isDefault: true },
];

const DEFAULT_PRODUCT_CATEGORIES = [
  { name: "Blouse", isDefault: true },
  { name: "Kurti", isDefault: true },
  { name: "Co-ord Set", isDefault: true },
];

const DEFAULT_EXPENSE_CATEGORIES: { name: string; accountCode: string }[] = [
  { name: "Employee salary", accountCode: "5100" },
  { name: "Fabric purchase", accountCode: "5001" },
  { name: "Accessories purchase", accountCode: "5001" },
  { name: "Job work", accountCode: "5110" },
  { name: "Porter charges", accountCode: "5120" },
  { name: "Loading and unloading", accountCode: "5120" },
  { name: "Transportation", accountCode: "5120" },
  { name: "Machine repair", accountCode: "5200" },
  { name: "Machine maintenance", accountCode: "5200" },
  { name: "Electricity bill", accountCode: "5210" },
  { name: "Factory rent", accountCode: "5220" },
  { name: "Water bill", accountCode: "5210" },
  { name: "Tea and snacks", accountCode: "5230" },
  { name: "Cleaning expenses", accountCode: "5230" },
  { name: "Stationery", accountCode: "5230" },
  { name: "Internet and mobile recharge", accountCode: "5230" },
  { name: "Packaging", accountCode: "5130" },
  { name: "Fuel", accountCode: "5120" },
  { name: "Office expenses", accountCode: "5230" },
  { name: "Miscellaneous expenses", accountCode: "5230" },
];

async function main() {
  console.log("Seeding VastraERP database...");

  // 1. Company Settings
  await prisma.companySettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: "Siddhi Vinayak Creation",
      address: "Plot 42, Textile Industrial Estate, Ring Road, Surat, Gujarat - 395002",
      mobile: "+91 98765 43210",
      gstin: "24AABCS1429B1Z5",
      financialYearStartMonth: 4,
      activeFinancialYear: "2026-27",
      challanPrefix: "CH",
      challanPadding: 4,
      invoicePrefix: "INV",
      billPrefix: "PUR",
      batchPrefix: "BATCH",
      defaultLanguage: "en",
    },
  });

  // 2. Two Authorized Users (Admin & Staff)
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "Admin@1234";
  const staffPassword = process.env.SEED_STAFF_PASSWORD || "Staff@1234";

  const adminUser = await prisma.user.upsert({
    where: { userId: "admin" },
    update: {},
    create: {
      userId: "admin",
      name: "Managing Director (Admin)",
      mobile: "+91 98765 43210",
      passwordHash: hashPassword(adminPassword),
      role: "ADMIN",
      permissions: ADMIN_DEFAULT_PERMISSIONS,
      language: "en",
      theme: "light",
      isActive: true,
    },
  });

  await prisma.user.upsert({
    where: { userId: "staff" },
    update: {},
    create: {
      userId: "staff",
      name: "Factory Manager (Staff)",
      mobile: "+91 98765 43211",
      passwordHash: hashPassword(staffPassword),
      role: "STAFF",
      permissions: STAFF_DEFAULT_PERMISSIONS,
      language: "en",
      theme: "light",
      isActive: true,
    },
  });

  if (isSupabaseConfigured()) {
    await upsertSupabaseAuthUser("admin", adminPassword, "ADMIN");
    await upsertSupabaseAuthUser("staff", staffPassword, "STAFF");
  }

  // 3. Chart of Accounts
  const accountMap = new Map<string, string>();
  for (const acc of SYSTEM_ACCOUNTS) {
    const upserted = await prisma.account.upsert({
      where: { code: acc.code },
      update: {},
      create: {
        code: acc.code,
        name: acc.name,
        type: acc.type,
        subType: acc.subType,
        openingBalance: 0,
        openingBalanceType: acc.openingBalanceType,
        isSystem: true,
        isActive: true,
      },
    });
    accountMap.set(acc.code, upserted.id);
  }

  // 4. Material Categories & Units & Product Categories
  for (const cat of DEFAULT_MATERIAL_CATEGORIES) {
    await prisma.materialCategory.upsert({
      where: { name: cat.name },
      update: {},
      create: cat,
    });
  }

  for (const unit of DEFAULT_UNITS) {
    await prisma.measurementUnit.upsert({
      where: { code: unit.code },
      update: {},
      create: unit,
    });
  }

  for (const pCat of DEFAULT_PRODUCT_CATEGORIES) {
    await prisma.productCategory.upsert({
      where: { name: pCat.name },
      update: {},
      create: pCat,
    });
  }

  // 5. Default 20 Expense Categories
  for (const expCat of DEFAULT_EXPENSE_CATEGORIES) {
    const accountId = accountMap.get(expCat.accountCode);
    if (accountId) {
      await prisma.expenseCategory.upsert({
        where: { name: expCat.name },
        update: {},
        create: {
          name: expCat.name,
          accountId,
          isDefault: true,
          isActive: true,
        },
      });
    }
  }

  // 6. Optional Development Sample Data (ONLY in development when explicitly seeded & DB has no employees yet)
  const existingEmpCount = await prisma.employee.count();
  if (process.env.NODE_ENV !== "production" && existingEmpCount === 0) {
    console.log("Inserting development sample records...");

    // Set opening balances on Cash, Bank & Owner Capital (balanced!)
    const cashId = accountMap.get("1001")!;
    const bankId = accountMap.get("1002")!;
    const capitalId = accountMap.get("3001")!;

    await prisma.account.update({
      where: { id: cashId },
      data: { openingBalance: 150000, openingBalanceType: "DEBIT" },
    });
    await prisma.account.update({
      where: { id: bankId },
      data: {
        openingBalance: 850000,
        openingBalanceType: "DEBIT",
        bankName: "HDFC Bank - Ring Road Surat",
        bankAccountNumber: "50200012345678",
        bankIfsc: "HDFC0000251",
      },
    });
    await prisma.account.update({
      where: { id: capitalId },
      data: { openingBalance: 1000000, openingBalanceType: "CREDIT" },
    });

    // Sample Parties
    const supplier = await prisma.party.create({
      data: {
        code: "PTY-0001",
        name: "Ambika Silk & Cotton Mills",
        partyType: "SUPPLIER",
        contactPerson: "Rameshbhai Patel",
        mobile: "9825011223",
        address: "Shop 108, Millennium Textile Market, Surat",
        gstin: "24AAACA4521B1Z2",
        creditTermsDays: 30,
        createdById: adminUser.id,
      },
    });

    const customer = await prisma.party.create({
      data: {
        code: "PTY-0002",
        name: "Nari Boutique & Ethnic Wear",
        partyType: "CUSTOMER",
        contactPerson: "Meera Shah",
        mobile: "9898044556",
        address: "CG Road, Navrangpura, Ahmedabad",
        gstin: "24AABCN8821K1Z9",
        creditTermsDays: 15,
        createdById: adminUser.id,
      },
    });

    const jobWorker = await prisma.party.create({
      data: {
        code: "PTY-0003",
        name: "Kiran Embroidery & Handwork",
        partyType: "JOB_WORKER",
        contactPerson: "Kiranbhai Solanki",
        mobile: "9725033445",
        address: "Udhna Magdalla Road, Surat",
        creditTermsDays: 15,
        createdById: adminUser.id,
      },
    });

    await prisma.party.create({
      data: {
        code: "PTY-0004",
        name: "Maruti Tempo & Porter Services",
        partyType: "TRANSPORT_PROVIDER",
        contactPerson: "Suresh Yadav",
        mobile: "9909055667",
        address: "Sahara Darwaja, Surat",
        creditTermsDays: 7,
        createdById: adminUser.id,
      },
    });

    // Sample Employees
    await prisma.employee.createMany({
      data: [
        {
          employeeCode: "EMP-0001",
          fullName: "Maheshbhai Solanki",
          mobile: "9825100001",
          department: "Cutting",
          designation: "Master Cutter",
          joiningDate: new Date("2024-04-01"),
          salaryType: "MONTHLY",
          salaryAmount: 24000,
          overtimeRate: 150,
          createdById: adminUser.id,
        },
        {
          employeeCode: "EMP-0002",
          fullName: "GeetabenParmar",
          mobile: "9825100002",
          department: "Stitching",
          designation: "Senior Tailor",
          joiningDate: new Date("2024-06-15"),
          salaryType: "PIECE_RATE",
          salaryAmount: 85,
          overtimeRate: 0,
          createdById: adminUser.id,
        },
        {
          employeeCode: "EMP-0003",
          fullName: "Raju Rathod",
          mobile: "9825100003",
          department: "Finishing & Packing",
          designation: "Helper / Ironing",
          joiningDate: new Date("2025-01-10"),
          salaryType: "DAILY",
          salaryAmount: 550,
          overtimeRate: 80,
          createdById: adminUser.id,
        },
      ],
    });

    // Sample Materials
    const fabricCat = await prisma.materialCategory.findUnique({ where: { name: "Fabric" } });
    const threadCat = await prisma.materialCategory.findUnique({ where: { name: "Thread" } });
    const laceCat = await prisma.materialCategory.findUnique({ where: { name: "Lace" } });

    if (fabricCat && threadCat && laceCat) {
      const mat1 = await prisma.material.create({
        data: {
          code: "MAT-0001",
          name: "Pure Cotton Cambric 60x60",
          categoryId: fabricCat.id,
          fabricType: "Cotton Cambric",
          color: "Maroon",
          unitCode: "METER",
          openingStock: 450,
          currentStock: 450,
          reorderLevel: 100,
          averageCost: 135,
          storageLocation: "Rack A-1",
          createdById: adminUser.id,
        },
      });
      await prisma.stockMovement.create({
        data: {
          materialId: mat1.id,
          movementType: "OPENING",
          quantity: 450,
          unitRate: 135,
          totalValue: 60750,
          balanceAfter: 450,
          reason: "Opening stock",
          createdById: adminUser.id,
        },
      });

      const mat2 = await prisma.material.create({
        data: {
          code: "MAT-0002",
          name: "Rayon Slub Printed Fabric",
          categoryId: fabricCat.id,
          fabricType: "Rayon Slub",
          color: "Mustard Yellow",
          unitCode: "METER",
          openingStock: 320,
          currentStock: 320,
          reorderLevel: 80,
          averageCost: 165,
          storageLocation: "Rack A-3",
          createdById: adminUser.id,
        },
      });
      await prisma.stockMovement.create({
        data: {
          materialId: mat2.id,
          movementType: "OPENING",
          quantity: 320,
          unitRate: 165,
          totalValue: 52800,
          balanceAfter: 320,
          reason: "Opening stock",
          createdById: adminUser.id,
        },
      });

      const mat3 = await prisma.material.create({
        data: {
          code: "MAT-0003",
          name: "Zari Border Lace 1.5 inch",
          categoryId: laceCat.id,
          color: "Antique Gold",
          unitCode: "ROLL",
          openingStock: 18,
          currentStock: 18,
          reorderLevel: 25, // Triggers low-stock alert for demo visibility!
          averageCost: 220,
          storageLocation: "Bin B-2",
          createdById: adminUser.id,
        },
      });
      await prisma.stockMovement.create({
        data: {
          materialId: mat3.id,
          movementType: "OPENING",
          quantity: 18,
          unitRate: 220,
          totalValue: 3960,
          balanceAfter: 18,
          reason: "Opening stock",
          createdById: adminUser.id,
        },
      });
    }

    // Sample Machines
    const today = new Date();
    const soon = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000);
    const later = new Date(today.getTime() + 45 * 24 * 60 * 60 * 1000);

    await prisma.machine.createMany({
      data: [
        {
          machineCode: "MCH-0001",
          name: "Juki DDL-8700 Lockstitch #1",
          machineType: "Single Needle Lockstitch",
          brand: "Juki",
          model: "DDL-8700",
          serialNumber: "JK8700-99124",
          purchaseDate: new Date("2024-02-15"),
          purchasePrice: 28500,
          condition: "GOOD",
          lastServiceDate: new Date("2026-09-10"),
          nextServiceDate: soon,
          warrantyDetails: "1 Year Manufacturer Warranty (Expired)",
          createdById: adminUser.id,
        },
        {
          machineCode: "MCH-0002",
          name: "Jack E4S Overlock 4-Thread",
          machineType: "Overlock",
          brand: "Jack",
          model: "E4S-4",
          serialNumber: "JKE4S-44210",
          purchaseDate: new Date("2025-05-01"),
          purchasePrice: 36000,
          condition: "EXCELLENT",
          lastServiceDate: new Date("2026-11-01"),
          nextServiceDate: later,
          warrantyDetails: "2 Years Motor Warranty",
          createdById: adminUser.id,
        },
      ],
    });

    // Sample Production Batch (Kurti)
    const kurtiCat = await prisma.productCategory.findUnique({ where: { name: "Kurti" } });
    if (kurtiCat) {
      await prisma.productionBatch.create({
        data: {
          batchNumber: "BATCH-2627-0001",
          designNumber: "D-1042",
          categoryId: kurtiCat.id,
          productName: "A-Line Chikankari Lace Kurti",
          color: "Maroon",
          size: "M, L, XL",
          plannedQty: 120,
          completedQty: 0,
          rejectedQty: 0,
          pendingQty: 120,
          currentStage: "STITCHING",
          startDate: new Date("2026-12-01"),
          expectedCompletionDate: new Date("2026-12-20"),
          status: "IN_PROGRESS",
          createdById: adminUser.id,
          stages: {
            create: [
              { stage: "FABRIC_RECEIVED", sequenceOrder: 1, receivedQty: 120, completedQty: 120, rejectedQty: 0 },
              { stage: "CUTTING", sequenceOrder: 2, receivedQty: 120, completedQty: 118, rejectedQty: 2 },
              { stage: "STITCHING", sequenceOrder: 3, receivedQty: 118, completedQty: 60, rejectedQty: 0 },
              { stage: "EMBROIDERY", sequenceOrder: 4, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "FINISHING", sequenceOrder: 5, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "QUALITY_CHECKING", sequenceOrder: 6, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "IRONING", sequenceOrder: 7, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "PACKING", sequenceOrder: 8, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "READY_STOCK", sequenceOrder: 9, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
              { stage: "DISPATCH", sequenceOrder: 10, receivedQty: 0, completedQty: 0, rejectedQty: 0 },
            ],
          },
        },
      });
    }

    // Keep references used
    void supplier;
    void customer;
    void jobWorker;
  }

  console.log("Database seed completed!");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
