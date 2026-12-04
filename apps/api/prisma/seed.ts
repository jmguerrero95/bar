import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcrypt";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("123456", 10);
  const pinHash = await bcrypt.hash("1234", 10);

  const tenant = await prisma.tenant.upsert({
    where: { slug: "la-33" },
    update: {},
    create: {
      name: "La 33 Tomadero",
      slug: "la-33",
      status: "ACTIVE",
      planType: "MEDIUM",
      maxDevices: 5,
      maxStations: 2,
      maxBranches: 1,
      features: { inventory: true, dian: false },
    },
  });

  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: "principal" } },
    update: { name: "Sede Principal", city: "Principal", isActive: true },
    create: {
      tenantId: tenant.id,
      name: "Sede Principal",
      code: "principal",
      city: "Principal",
      isActive: true,
    },
  });

  await prisma.cashRegister.upsert({
    where: { branchId_name: { branchId: branch.id, name: "Caja Principal" } },
    update: { isActive: true },
    create: {
      tenantId: tenant.id,
      branchId: branch.id,
      name: "Caja Principal",
      isActive: true,
    },
  });

  const barStation = await prisma.station.upsert({
    where: { branchId_key: { branchId: branch.id, key: "BAR" } },
    update: { name: "Barra Principal", sortOrder: 0, isActive: true },
    create: {
      tenantId: tenant.id,
      branchId: branch.id,
      name: "Barra Principal",
      key: "BAR",
      sortOrder: 0,
      isActive: true,
    },
  });

  const kitchenStation = await prisma.station.upsert({
    where: { branchId_key: { branchId: branch.id, key: "KITCHEN" } },
    update: { name: "Cocina", sortOrder: 1, isActive: true },
    create: {
      tenantId: tenant.id,
      branchId: branch.id,
      name: "Cocina",
      key: "KITCHEN",
      sortOrder: 1,
      isActive: true,
    },
  });

  const usersData = [
    { username: "admin", name: "Administrador", role: "OWNER" as const, pinHash, allBranches: true },
    { username: "caja1", name: "Cajero 1", role: "CASHIER" as const, pinHash: null, allBranches: false },
    { username: "mesero1", name: "Mesero 1", role: "WAITER" as const, pinHash: null, allBranches: false },
    { username: "barra1", name: "Barra 1", role: "BARTENDER" as const, pinHash: null, allBranches: false },
  ];

  for (const u of usersData) {
    const user = await prisma.user.upsert({
      where: { tenantId_username: { tenantId: tenant.id, username: u.username } },
      update: {
        passwordHash,
        pinHash: u.pinHash,
        role: u.role,
        name: u.name,
        allBranches: u.allBranches,
        isActive: true,
      },
      create: {
        tenantId: tenant.id,
        username: u.username,
        name: u.name,
        role: u.role,
        passwordHash,
        pinHash: u.pinHash,
        allBranches: u.allBranches,
        isActive: true,
      },
    });

    await prisma.userBranch.upsert({
      where: { userId_branchId: { userId: user.id, branchId: branch.id } },
      update: {},
      create: {
        tenantId: tenant.id,
        userId: user.id,
        branchId: branch.id,
      },
    });
  }

  // Tables (Mesa 1-10 => Salón Principal, Barra 1-2 => Barra)
  const tablesData: { name: string; zone: string; capacity: number }[] = [];
  for (let i = 1; i <= 10; i++) {
    tablesData.push({ name: `Mesa ${i}`, zone: "Salón Principal", capacity: 4 });
  }
  tablesData.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
  tablesData.push({ name: "Barra 2", zone: "Barra", capacity: 2 });
  let num = 1;
  for (const t of tablesData) {
    await prisma.table.upsert({
      where: { branchId_number: { branchId: branch.id, number: num } },
      update: { name: t.name, zone: t.zone, capacity: t.capacity, isActive: true },
      create: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: t.name,
        number: num,
        capacity: t.capacity,
        zone: t.zone,
        status: "FREE",
        isActive: true,
      },
    });
    num++;
  }

  // Categories + products (with realistic COGS & Blind Bottle Count targets)
  const catalog: {
    category: string;
    products: {
      name: string;
      priceCop: number;
      costCop: number;
      trackInventory?: boolean;
      trackBottleCount?: boolean;
      stock?: number;
      minStock?: number;
      sendToKds?: boolean;
      stationKey?: string;
    }[];
  }[] = [
    {
      category: "Cervezas",
      products: [
        { name: "Poker", priceCop: 5000, costCop: 2400, stock: 48 },
        { name: "Águila Light", priceCop: 5500, costCop: 2600, stock: 48 },
        { name: "Club Colombia Dorada", priceCop: 6500, costCop: 3100, stock: 24 },
        { name: "Corona", priceCop: 9000, costCop: 4300, stock: 24 },
      ],
    },
    {
      category: "Cubetas",
      products: [
        { name: "Cubeta x6 Poker", priceCop: 28000, costCop: 14400, stock: 8 },
        { name: "Cubeta x6 Club Colombia", priceCop: 36000, costCop: 18600, stock: 6 },
      ],
    },
    {
      category: "Botellas",
      products: [
        {
          name: "Aguardiente Antioqueño 750ml",
          priceCop: 75000,
          costCop: 34000,
          stock: 10,
          trackBottleCount: true,
        },
        {
          name: "Ron Viejo de Caldas 750ml",
          priceCop: 85000,
          costCop: 38000,
          stock: 8,
          trackBottleCount: true,
        },
      ],
    },
    {
      category: "Tragos",
      products: [
        { name: "Shot Aguardiente", priceCop: 5000, costCop: 2000, trackInventory: false, sendToKds: false },
        { name: "Trago Ron", priceCop: 8000, costCop: 3000, trackInventory: false, sendToKds: false },
      ],
    },
    {
      category: "Snacks",
      products: [
        { name: "Papas de Limón", priceCop: 4000, costCop: 1800, stock: 20 },
        { name: "Maní Salado", priceCop: 3500, costCop: 1500, stock: 20 },
        { name: "Picada Pequeña", priceCop: 25000, costCop: 11000, stock: 10, stationKey: "KITCHEN" },
      ],
    },
  ];

  let sortOrder = 0;
  for (const c of catalog) {
    const category = await prisma.category.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: c.category } },
      update: { sortOrder: sortOrder++, isActive: true },
      create: {
        tenantId: tenant.id,
        name: c.category,
        sortOrder: sortOrder++,
        isActive: true,
      },
    });

    for (const p of c.products) {
      const stationKey = p.stationKey ?? "BAR";
      const stationId = stationKey === "KITCHEN" ? kitchenStation.id : barStation.id;
      const existing = await prisma.product.findFirst({
        where: { tenantId: tenant.id, categoryId: category.id, name: p.name },
      });
      const product = existing
        ? await prisma.product.update({
            where: { id: existing.id },
            data: {
              priceCop: p.priceCop,
              costCop: existing.costCop === 0 ? p.costCop : existing.costCop,
              trackInventory: p.trackInventory ?? true,
              trackBottleCount: p.trackBottleCount ?? existing.trackBottleCount,
              stock: p.stock ?? existing.stock,
              minStock: p.minStock ?? 5,
              sendToKds: p.sendToKds ?? true,
              stationKey,
              isActive: true,
            },
          })
        : await prisma.product.create({
            data: {
              tenantId: tenant.id,
              categoryId: category.id,
              name: p.name,
              priceCop: p.priceCop,
              costCop: p.costCop,
              trackInventory: p.trackInventory ?? true,
              trackBottleCount: p.trackBottleCount ?? false,
              stock: p.stock ?? 0,
              minStock: p.minStock ?? 5,
              sendToKds: p.sendToKds ?? true,
              stationKey,
              isActive: true,
            },
          });

      await prisma.branchProduct.upsert({
        where: { branchId_productId: { branchId: branch.id, productId: product.id } },
        update: {
          stationId,
          minStock: p.minStock ?? 5,
          isActive: true,
        },
        create: {
          tenantId: tenant.id,
          branchId: branch.id,
          productId: product.id,
          stock: p.stock ?? 0,
          minStock: p.minStock ?? 5,
          stationId,
          isActive: true,
        },
      });
    }
  }

  console.log("Seed completed for tenant", tenant.slug, "branch", branch.code);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
