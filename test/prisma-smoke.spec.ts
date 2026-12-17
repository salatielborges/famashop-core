import { PrismaClient } from '@prisma/client';

describe('PrismaClient smoke test', () => {
  it('connects and queries empty tenants table', async () => {
    const prisma = new PrismaClient();
    await prisma.$connect();
    const result = await prisma.tenant.findMany();
    expect(result).toEqual([]);
    await prisma.$disconnect();
  });
});
