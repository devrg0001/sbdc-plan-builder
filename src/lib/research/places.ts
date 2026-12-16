import { SourceUnavailable } from "./http";

/**
 * Pluggable places lookup for nearby competitors and anchors. The Google Places (New) provider
 * is used when GOOGLE_PLACES_API_KEY is set; otherwise "none", and the advisor uses cited web
 * search instead. Queries carry only a business category and a city, never personal details.
 */
export interface Place {
  name: string;
  address: string | null;
  rating: number | null;
  ratingCount: number | null;
  types: string[];
  url: string | null;
}

export interface PlacesProvider {
  id: string;
  search(query: string, near: string): Promise<Place[]>;
}

const none: PlacesProvider = {
  id: "none",
  async search() {
    throw new SourceUnavailable("No places provider is configured (set GOOGLE_PLACES_API_KEY), so use web search.");
  },
};

const google = (key: string): PlacesProvider => ({
  id: "google_places",
  async search(query, near) {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.types,places.googleMapsUri",
      },
      body: JSON.stringify({ textQuery: `${query} near ${near}`, pageSize: 10 }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new SourceUnavailable(`Places search answered ${res.status}`);
    const body = (await res.json()) as { places?: { displayName?: { text: string }; formattedAddress?: string; rating?: number; userRatingCount?: number; types?: string[]; googleMapsUri?: string }[] };
    return (body.places ?? []).map((p) => ({ name: p.displayName?.text ?? "", address: p.formattedAddress ?? null, rating: p.rating ?? null, ratingCount: p.userRatingCount ?? null, types: p.types ?? [], url: p.googleMapsUri ?? null }));
  },
});

export function placesProvider(): PlacesProvider {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  return key ? google(key) : none;
}
