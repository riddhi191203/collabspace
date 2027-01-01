import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client";

export * from "../generated/prisma/client";

export function createDb(url: string, max = 10) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max }) });
}
export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
