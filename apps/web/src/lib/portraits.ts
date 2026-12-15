export const PORTRAITS = [
  { id: "mira", name: "Mira" },
  { id: "elias", name: "Elias" },
  { id: "jade", name: "Jade" },
  { id: "kai", name: "Kai" }
] as const;

export type PortraitId = (typeof PORTRAITS)[number]["id"];

export function portraitFor(slug?: string): PortraitId {
  switch (slug) {
    case "pizzeria":
      return "elias";
    case "flights":
      return "kai";
    case "telecom":
      return "jade";
    default:
      return "mira";
  }
}

export function portraitUrl(id: PortraitId) {
  return `/avatars/${id}.webp`;
}

export function humanPreview(id: PortraitId) {
  return `/avatars/${id}-3d.webp`;
}

export function builtInAvatar(avatar: string) {
  return PORTRAITS.find((p) => avatar === `portrait:${p.id}` || avatar === `human:${p.id}`);
}
