import bcrypt from "bcrypt";
import Appconfig from "@/configs/main.mts";

const BCRYPT_SALT_ROUNDS = Appconfig.SALT;

let dummyHashPromise: Promise<string> | null = null;

class PasswordService {
  static async hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_SALT_ROUNDS);
  }

  static async compare(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }

  /** Same-cost dummy so missing-user login takes as long as a real compare. */
  static dummyHash(): Promise<string> {
    dummyHashPromise ??= bcrypt.hash("timing-dummy", BCRYPT_SALT_ROUNDS);
    return dummyHashPromise;
  }
}

export default PasswordService;
