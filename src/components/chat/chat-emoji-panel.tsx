"use client";

import EmojiPicker, {
  Categories,
  EmojiStyle,
  SkinTonePickerLocation,
  SuggestionMode,
  Theme,
  type CategoryConfig,
  type EmojiClickData,
  type PickerLabels,
} from "emoji-picker-react";

const ID_CATEGORIES: CategoryConfig[] = [
  { category: Categories.SUGGESTED, name: "Terbaru" },
  { category: Categories.SMILEYS_PEOPLE, name: "Smiley & Orang" },
  { category: Categories.ANIMALS_NATURE, name: "Hewan & Alam" },
  { category: Categories.FOOD_DRINK, name: "Makanan & Minuman" },
  { category: Categories.ACTIVITIES, name: "Aktivitas" },
  { category: Categories.TRAVEL_PLACES, name: "Perjalanan & Tempat" },
  { category: Categories.OBJECTS, name: "Objek" },
  { category: Categories.SYMBOLS, name: "Simbol" },
  { category: Categories.FLAGS, name: "Bendera" },
];

const ID_LABELS: Partial<PickerLabels> = {
  searchPlaceholder: "Cari Emoji",
  searchLabel: "Cari emoji",
  searchClear: "Hapus pencarian emoji",
  searchResultsNone: "Emoji tidak ditemukan",
  searchResultsOne: "1 emoji ditemukan",
  searchResultsMany: "%n emoji ditemukan",
  searchResults: "Hasil pencarian",
  categoryNavigation: "Kategori emoji",
  loading: "Memuat emoji...",
  loadingError: "Gagal memuat daftar emoji.",
  retryLoading: "Coba lagi",
};

export default function ChatEmojiPanel({
  isDark,
  onSelect,
}: {
  isDark: boolean;
  onSelect: (emoji: string) => void;
}) {
  return (
    <EmojiPicker
      onEmojiClick={(emojiData: EmojiClickData) => onSelect(emojiData.emoji)}
      colorScheme={isDark ? Theme.DARK : Theme.LIGHT}
      emojiStyle={EmojiStyle.NATIVE}
      suggestedEmojisMode={SuggestionMode.RECENT}
      skinTonePickerLocation={SkinTonePickerLocation.NONE}
      categories={ID_CATEGORIES}
      labels={ID_LABELS}
      previewConfig={{ showPreview: false }}
      autoFocusSearch={false}
      lazyLoadEmojis
      width="100%"
      height={340}
    />
  );
}
