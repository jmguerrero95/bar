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
      maxStations: 1,
      features: { inventory: true, dian: false },
    },
  });

  const usersData = [
    { username: "admin", name: "Administrador", role: "OWNER" as const, pinHash },
    { username: "caja1", name: "Cajero 1", role: "CASHIER" as const, pinHash: null },
    { username: "mesero1", name: "Mesero 1", role: "WAITER" as const, pinHash: null },
    { username: "barra1", name: "Barra 1", role: "BARTENDER" as const, pinHash: null },
  ];

  for (const u of usersData) {
    await prisma.user.upsert({
      where: { tenantId_username: { tenantId: tenant.id, username: u.username } },
      update: { passwordHash, pinHash: u.pinHash, role: u.role, name: u.name, isActive: true },
      create: {
        tenantId: tenant.id,
        username: u.username,
        name: u.name,
        role: u.role,
        passwordHash,
        pinHash: u.pinHash,
        isActive: true,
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
      where: { tenantId_number: { tenantId: tenant.id, number: num } },
      update: { name: t.name, zone: t.zone, capacity: t.capacity, isActive: true },
      create: {
        tenantId: tenant.id,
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

  // Categories + products
  const catalog: { category: string; products: { name: string; priceCop: number; trackInventory?: boolean; stock?: number; minStock?: number; sendToKds?: boolean }[] }[] = [
    {
      category: "Cervezas",
      products: [
        { name: "Poker", priceCop: 5000, stock: 48 },
        { name: "Águila Light", priceCop: 5500, stock: 48 },
        { name: "Club Colombia Dorada", priceCop: 6500, stock: 24 },
        { name: "Corona", priceCop: 9000, stock: 24 },
      ],
    },
    {
      category: "Cubetas",
      products: [
        { name: "Cubeta x6 Poker", priceCop: 28000, stock: 8 },
        { name: "Cubeta x6 Club Colombia", priceCop: 36000, stock: 6 },
      ],
    },
    {
      category: "Botellas",
      products: [
        { name: "Aguardiente Antioqueño 750ml", priceCop: 75000, stock: 10 },
        { name: "Ron Viejo de Caldas 750ml", priceCop: 85000, stock: 8 },
      ],
    },
    {
      category: "Tragos",
      products: [
        { name: "Shot Aguardiente", priceCop: 5000, trackInventory: false, sendToKds: false },
        { name: "Trago Ron", priceCop: 8000, trackInventory: false, sendToKds: false },
      ],
    },
    {
      category: "Snacks",
      products: [
        { name: "Papas de Limón", priceCop: 4000, stock: 20 },
        { name: "Maní Salado", priceCop: 3500, stock: 20 },
        { name: "Picada Pequeña", priceCop: 25000, stock: 10 },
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
      const existing = await prisma.product.findFirst({
        where: { tenantId: tenant.id, categoryId: category.id, name: p.name },
      });
      if (existing) {
        await prisma.product.update({
          where: { id: existing.id },
          data: {
            priceCop: p.priceCop,
            trackInventory: p.trackInventory ?? true,
            stock: p.stock ?? existing.stock,
            minStock: p.minStock ?? 5,
            sendToKds: p.sendToKds ?? true,
            isActive: true,
          },
        });
      } else {
        await prisma.product.create({
          data: {
            tenantId: tenant.id,
            categoryId: category.id,
            name: p.name,
            priceCop: p.priceCop,
            trackInventory: p.trackInventory ?? true,
            stock: p.stock ?? 0,
            minStock: p.minStock ?? 5,
            sendToKds: p.sendToKds ?? true,
            isActive: true,
          },
        });
      }
    }
  }

  console.log("Seed completed for tenant", tenant.slug);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });