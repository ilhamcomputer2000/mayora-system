import { ProductManager } from "@/components/admin/product-manager";
import { requireAdmin } from "@/lib/auth";
import { isStorageConfigured } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage() {
  const auth = await requireAdmin();
  const supabase = await createClient();

  const { data: products, error } = await supabase
    .from("products")
    .select("*")
    .order("sku_baru", { ascending: true })
    .order("nama_produk", { ascending: true });

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat produk: {error.message}
        </div>
      )}
      <ProductManager
        initialProducts={products ?? []}
        adminUserId={auth.userId}
        storageEnabled={isStorageConfigured()}
      />
    </div>
  );
}
