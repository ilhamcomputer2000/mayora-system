import { z } from "zod";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_UPLOAD_BYTES = 1 * 1024 * 1024; // 1 MB

export const transactionTypeSchema = z.enum(["penjualan", "permintaan_barang"]);

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

export const attachmentKeySchema = z
  .string()
  .regex(
    /^attachments\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)$/,
    "Key lampiran tidak valid"
  )
  .nullable()
  .optional();

export const productImageKeySchema = z
  .string()
  .regex(
    /^products\/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)$/,
    "Key foto produk tidak valid"
  )
  .nullable()
  .optional();

export const transactionItemInputSchema = z.object({
  product_id: z.string().uuid("ID produk tidak valid"),
  qty: z
    .number()
    .int("QTY harus bilangan bulat")
    .positive("QTY harus lebih dari 0")
    .max(1000000, "QTY terlalu besar"),
});

export const submitTransactionSchema = z.object({
  type: transactionTypeSchema,
  trx_date: dateStringSchema,
  notes: z.string().max(500, "Catatan maksimal 500 karakter").nullable().optional(),
  attachment_key: attachmentKeySchema,
  items: z
    .array(transactionItemInputSchema)
    .min(1, "Minimal 1 produk dengan QTY > 0 harus dipilih")
    .max(200, "Maksimal 200 item per transaksi"),
  sales_user_id: z.string().uuid().nullable().optional(),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,128}$/, "Format idempotency key tidak valid")
    .nullable()
    .optional(),
});

export const adminUpdateTransactionSchema = z.object({
  type: transactionTypeSchema,
  trx_date: dateStringSchema,
  notes: z.string().max(500, "Catatan maksimal 500 karakter").nullable().optional(),
  items: z
    .array(transactionItemInputSchema)
    .min(1, "Minimal 1 item dengan QTY > 0 wajib ada")
    .max(200, "Maksimal 200 item per transaksi"),
});

export const presignRequestSchema = z.object({
  purpose: z.enum(["product", "attachment"]),
  contentType: z.enum(ALLOWED_IMAGE_MIME_TYPES, {
    message: "Format gambar harus JPEG, PNG, atau WebP",
  }),
  fileSize: z
    .number()
    .int()
    .positive("Ukuran file harus lebih dari 0")
    .max(MAX_UPLOAD_BYTES, "Ukuran file maksimal 1 MB"),
});

export const deleteObjectSchema = z.object({
  objectKey: z
    .string()
    .min(1, "Object key wajib diisi")
    .refine(
      (val) =>
        !val.includes("..") &&
        (/^(products\/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)|attachments\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.(webp|jpg|jpeg|png))$/.test(
          val
        )),
      "Format object key tidak valid"
    ),
});

export const productFormSchema = z.object({
  sku_lama: z.string().trim().max(64).nullable().optional(),
  sku_baru: z.string().trim().min(1, "SKU baru wajib diisi").max(64),
  nama_produk: z.string().trim().min(1, "Nama produk wajib diisi").max(200),
  kategori: z.string().trim().max(80).nullable().optional(),
  satuan_default: z.string().trim().max(40).nullable().optional(),
  harga: z.number().min(0, "Harga tidak boleh negatif").max(999999999999),
  stok: z.number().int("Stok harus bilangan bulat").min(0, "Stok tidak boleh negatif").max(100000000),
  area_cover: z.string().trim().max(120).nullable().optional(),
  nama_tl: z.string().trim().max(120).nullable().optional(),
  is_active: z.boolean(),
  source_row_note: z.string().trim().max(200).nullable().optional(),
});

export const bulkDeleteProductsSchema = z.object({
  ids: z
    .array(z.string().uuid("ID produk tidak valid"))
    .min(1, "Pilih minimal 1 produk untuk dihapus")
    .max(500, "Maksimal 500 produk dapat dihapus sekaligus"),
});

export const fulfillRequestSchema = z.object({
  addStock: z.boolean().default(true),
  note: z.string().max(300, "Catatan maksimal 300 karakter").nullable().optional(),
});

export const syncStockRequestsSchema = z.object({
  productId: z.string().uuid("ID produk tidak valid"),
  previousStock: z.number().int().min(0),
  newStock: z.number().int().min(0),
});

export const bulkDeleteTransactionsSchema = z.object({
  ids: z
    .array(z.string().uuid("ID transaksi tidak valid"))
    .min(1, "Pilih minimal 1 transaksi untuk dihapus")
    .max(200, "Maksimal 200 transaksi dapat dihapus sekaligus"),
});

export const bulkDeleteUsersSchema = z.object({
  ids: z
    .array(z.string().uuid("ID akun tidak valid"))
    .min(1, "Pilih minimal 1 akun untuk dihapus")
    .max(100, "Maksimal 100 akun dapat dihapus sekaligus"),
});

export const bulkUpdateUserStatusSchema = z.object({
  ids: z
    .array(z.string().uuid("ID akun tidak valid"))
    .min(1, "Pilih minimal 1 akun")
    .max(200, "Maksimal 200 akun dapat diperbarui sekaligus"),
  is_active: z.boolean(),
});

export const createUserSchema = z.object({
  email: z.string().trim().email("Format email tidak valid"),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .max(72, "Password maksimal 72 karakter"),
  full_name: z
    .string()
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter")
    .max(120, "Nama lengkap maksimal 120 karakter"),
  role: z.enum(["user", "admin"]).default("user"),
});

export const updateUserSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter")
      .max(120, "Nama lengkap maksimal 120 karakter")
      .optional(),
    email: z.string().trim().email("Format email tidak valid").optional(),
    role: z.enum(["user", "admin"]).optional(),
    is_active: z.boolean().optional(),
    new_password: z
      .string()
      .min(8, "Password baru minimal 8 karakter")
      .max(72, "Password maksimal 72 karakter")
      .optional(),
  })
  .refine(
    (data) =>
      data.full_name !== undefined ||
      data.email !== undefined ||
      data.role !== undefined ||
      data.is_active !== undefined ||
      data.new_password !== undefined,
    { message: "Tidak ada perubahan yang dikirim" }
  );

export const loginSchema = z.object({
  email: z.string().trim().email("Masukkan alamat email yang valid"),
  password: z.string().min(1, "Password wajib diisi"),
});
