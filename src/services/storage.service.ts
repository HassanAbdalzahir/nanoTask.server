import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../config/env";
import logger from "../utils/logger";

class StorageService {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  constructor() {
    this.initializeClient();
  }

  private initializeClient(): void {
    if (!env.S3_PROVIDER || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY || !env.S3_BUCKET) {
      logger.info("S3 not configured. File uploads will use local disk. Set S3_* envs to enable S3.");
      return;
    }

    const config: any = {
      region: env.S3_REGION || undefined,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    };

    if (env.S3_ENDPOINT) {
      config.endpoint = env.S3_ENDPOINT;
      config.forcePathStyle = env.S3_FORCE_PATH_STYLE;
    }

    this.client = new S3Client(config);
    this.bucket = env.S3_BUCKET;
    logger.info("S3 client initialized");
  }

  async uploadBuffer(buffer: Buffer, key: string, contentType: string): Promise<string | null> {
    if (!this.client || !this.bucket) return null;

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        })
      );

      // Return a public URL (may vary depending on provider)
      const url = env.S3_ENDPOINT
        ? `${env.S3_ENDPOINT.replace(/\/+$/, "")}/${this.bucket}/${key}`
        : `https://${this.bucket}.s3.${env.S3_REGION}.amazonaws.com/${key}`;

      return url;
    } catch (error) {
      logger.error("S3 upload failed:", error);
      return null;
    }
  }

  async deleteKey(key: string): Promise<boolean> {
    if (!this.client || !this.bucket) return false;

    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      return true;
    } catch (error) {
      logger.error("S3 delete failed:", error);
      return false;
    }
  }
}

export const storageService = new StorageService();
export default storageService;
