/**
 * src/types/database.ts
 * Satu sumber kebenaran TypeScript types — wajib 100% sinkron dengan
 * supabase/migrations/0001_init.sql + 0002_profiles_updated_at.sql
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "user" | "admin";
export type TransactionType = "penjualan" | "permintaan_barang";
export type ChatRoomType = "group" | "direct";
export type ChatMessageType = "text" | "call";
export type CallOutcome =
  | "completed"
  | "missed"
  | "cancelled"
  | "rejected"
  | "busy"
  | "failed";

export interface CallMeta {
  call_id: string;
  outcome: CallOutcome;
  duration_sec?: number;
}

export interface ChatContact {
  id: string;
  full_name: string;
  role: UserRole;
  last_seen_at?: string | null;
}

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: UserRole;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: UserRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          role?: UserRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          sku_lama: string | null;
          sku_baru: string;
          nama_produk: string;
          kategori: string | null;
          satuan_default: string | null;
          harga: number;
          stok: number;
          area_cover: string | null;
          nama_tl: string | null;
          image_key: string | null;
          image_url: string | null;
          is_active: boolean;
          source_row_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          sku_lama?: string | null;
          sku_baru: string;
          nama_produk: string;
          kategori?: string | null;
          satuan_default?: string | null;
          harga?: number;
          stok?: number;
          area_cover?: string | null;
          nama_tl?: string | null;
          image_key?: string | null;
          image_url?: string | null;
          is_active?: boolean;
          source_row_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          sku_lama?: string | null;
          sku_baru?: string;
          nama_produk?: string;
          kategori?: string | null;
          satuan_default?: string | null;
          harga?: number;
          stok?: number;
          area_cover?: string | null;
          nama_tl?: string | null;
          image_key?: string | null;
          image_url?: string | null;
          is_active?: boolean;
          source_row_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          id: string;
          type: TransactionType;
          sales_user_id: string;
          sales_name_snapshot: string;
          trx_date: string;
          notes: string | null;
          attachment_key: string | null;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          type: TransactionType;
          sales_user_id: string;
          sales_name_snapshot: string;
          trx_date: string;
          notes?: string | null;
          attachment_key?: string | null;
          idempotency_key?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          type?: TransactionType;
          sales_user_id?: string;
          sales_name_snapshot?: string;
          trx_date?: string;
          notes?: string | null;
          attachment_key?: string | null;
          idempotency_key?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transactions_sales_user_id_fkey";
            columns: ["sales_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      transaction_items: {
        Row: {
          id: string;
          transaction_id: string;
          product_id: string;
          sku_lama_snapshot: string | null;
          sku_baru_snapshot: string;
          nama_produk_snapshot: string;
          qty: number;
        };
        Insert: {
          id?: string;
          transaction_id: string;
          product_id: string;
          sku_lama_snapshot?: string | null;
          sku_baru_snapshot: string;
          nama_produk_snapshot: string;
          qty: number;
        };
        Update: {
          id?: string;
          transaction_id?: string;
          product_id?: string;
          sku_lama_snapshot?: string | null;
          sku_baru_snapshot?: string;
          nama_produk_snapshot?: string;
          qty?: number;
        };
        Relationships: [
          {
            foreignKeyName: "transaction_items_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transaction_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string;
          before_data: Json | null;
          after_data: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id: string;
          before_data?: Json | null;
          after_data?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          actor_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string;
          before_data?: Json | null;
          after_data?: Json | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_messages: {
        Row: {
          id: string;
          room_type: ChatRoomType;
          sender_id: string;
          recipient_id: string | null;
          message_type: ChatMessageType;
          body: string;
          reply_to_id: string | null;
          call_meta: Json | null;
          is_deleted: boolean;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          room_type: ChatRoomType;
          sender_id: string;
          recipient_id?: string | null;
          message_type?: ChatMessageType;
          body?: string;
          reply_to_id?: string | null;
          call_meta?: Json | null;
          is_deleted?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          room_type?: ChatRoomType;
          sender_id?: string;
          recipient_id?: string | null;
          message_type?: ChatMessageType;
          body?: string;
          reply_to_id?: string | null;
          call_meta?: Json | null;
          is_deleted?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_messages_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_presence: {
        Row: {
          user_id: string;
          last_seen_at: string;
        };
        Insert: {
          user_id: string;
          last_seen_at?: string;
        };
        Update: {
          user_id?: string;
          last_seen_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_presence_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_message_reads: {
        Row: {
          message_id: string;
          user_id: string;
          read_at: string;
        };
        Insert: {
          message_id: string;
          user_id: string;
          read_at?: string;
        };
        Update: {
          message_id?: string;
          user_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_message_reads_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "chat_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_message_reads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sales_limits: {
        Row: {
          sales_user_id: string;
          limit_amount: number;
          notes: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          sales_user_id: string;
          limit_amount?: number;
          notes?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          sales_user_id?: string;
          limit_amount?: number;
          notes?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sales_limits_sales_user_id_fkey";
            columns: ["sales_user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_limits_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_active_user: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      submit_transaction: {
        Args: {
          p_type: TransactionType;
          p_trx_date: string;
          p_notes: string | null;
          p_attachment_key: string | null;
          p_items: Json;
          p_sales_user_id?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      admin_update_transaction: {
        Args: {
          p_transaction_id: string;
          p_type: TransactionType;
          p_trx_date: string;
          p_notes: string | null;
          p_items: Json;
        };
        Returns: undefined;
      };
      admin_delete_transaction: {
        Args: {
          p_transaction_id: string;
        };
        Returns: string | null;
      };
      mark_direct_messages_read: {
        Args: {
          p_peer_id: string;
        };
        Returns: number;
      };
      mark_group_messages_read: {
        Args: Record<string, never>;
        Returns: number;
      };
      soft_delete_chat_message: {
        Args: {
          p_message_id: string;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Product = Database["public"]["Tables"]["products"]["Row"];
export type Transaction = Database["public"]["Tables"]["transactions"]["Row"];
export type TransactionItem = Database["public"]["Tables"]["transaction_items"]["Row"];
export type AuditLog = Database["public"]["Tables"]["audit_logs"]["Row"];
export type ChatMessage = Database["public"]["Tables"]["chat_messages"]["Row"];
export type ChatMessageRead = Database["public"]["Tables"]["chat_message_reads"]["Row"];
export type SalesLimit = Database["public"]["Tables"]["sales_limits"]["Row"];

export type TransactionWithItems = Transaction & {
  transaction_items: TransactionItem[];
};
