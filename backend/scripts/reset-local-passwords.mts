import PasswordService from "../src/lib/brcypt.mts";
import { prisma } from "../src/lib/prisma.mts";

async function main() {
  const buyerResets = [
    { email: "admin@iravya.ai", password: "Admin@1234" },
    { email: "staff@iravya.ai", password: "Staff@1234" },
  ];

  for (const u of buyerResets) {
    const user = await prisma.user.findUnique({ where: { email: u.email } });
    if (!user) {
      console.log(`SKIP missing ${u.email}`);
      continue;
    }
    const passwordHash = await PasswordService.hash(u.password);
    await prisma.user.update({
      where: { email: u.email },
      data: { passwordHash, isActive: true },
    });
    console.log(`RESET ${u.email}`);
  }

  const vendors = await prisma.user.findMany({
    where: { role: "VENDOR" },
    select: { email: true },
  });
  const vendorHash = await PasswordService.hash("Vendor@1234");
  for (const v of vendors) {
    await prisma.user.update({
      where: { email: v.email },
      data: { passwordHash: vendorHash, isActive: true },
    });
    console.log(`RESET vendor ${v.email}`);
  }

  console.log("DONE");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
