import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";
import type { Track } from "@/app/lib/types";
import { nanoid } from "@/app/lib/nanoid";

// ─── Mappers ────────────────────────────────────────────────────────────────

function rowToTrack(row: Record<string, unknown>): Track {
  return {
    id: row.id as string,
    name: row.name as string,
    type: row.type as Track["type"],
    color: row.color as string,
    icon: row.icon as string,
    weeklyTarget: row.weekly_target as number,
    config: row.config as Track["config"],
    createdAt: row.created_at as number,
    archivedAt: row.archived_at as number | undefined ?? undefined,
    order: row.order as number,
  };
}

// ─── Queries ────────────────────────────────────────────────────────────────

export async function getActiveTracks(): Promise<Track[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("tracks")
    .select("*")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("order", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(rowToTrack);
}

export async function createTrack(
  data: Omit<Track, "id" | "createdAt" | "order">
): Promise<Track> {
  const userId = await getUserId();
  const { count, error: countError } = await supabase
    .from("tracks")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  // Without the count the new track's position is unknown: fail rather than
  // insert it at position 0 next to an existing track.
  if (countError) throw countError;

  const track: Track = {
    ...data,
    id: nanoid(),
    createdAt: Date.now(),
    order: count ?? 0,
  };

  const { error } = await supabase.from("tracks").insert({
    id: track.id,
    user_id: userId,
    name: track.name,
    type: track.type,
    color: track.color,
    icon: track.icon,
    weekly_target: track.weeklyTarget,
    config: track.config,
    created_at: track.createdAt,
    archived_at: track.archivedAt ?? null,
    order: track.order,
  });
  if (error) throw error;
  return track;
}

export async function updateTrack(
  id: string,
  data: Partial<Omit<Track, "id" | "createdAt">>
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (data.name !== undefined)         row.name = data.name;
  if (data.type !== undefined)         row.type = data.type;
  if (data.color !== undefined)        row.color = data.color;
  if (data.icon !== undefined)         row.icon = data.icon;
  if (data.weeklyTarget !== undefined) row.weekly_target = data.weeklyTarget;
  if (data.config !== undefined)       row.config = data.config;
  if (data.archivedAt !== undefined)   row.archived_at = data.archivedAt;
  if (data.order !== undefined)        row.order = data.order;

  const userId = await getUserId();
  const { error } = await supabase.from("tracks").update(row).eq("user_id", userId).eq("id", id);
  if (error) throw error;
}

export async function archiveTrack(id: string): Promise<void> {
  const userId = await getUserId();
  const { error } = await supabase
    .from("tracks")
    .update({ archived_at: Date.now() })
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw error;
}

export async function reorderTracks(ids: string[]): Promise<void> {
  const userId = await getUserId();
  const results = await Promise.all(
    ids.map((id, i) =>
      supabase.from("tracks").update({ order: i }).eq("user_id", userId).eq("id", id)
    )
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw failed.error;
}

export async function seedDefaultTracks(): Promise<void> {
  const userId = await getUserId();
  const { count, error: countError } = await supabase
    .from("tracks")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  // A failed count says nothing about the user's tracks: seeding anyway would
  // duplicate the defaults of a user who already has tracks.
  if (countError) throw countError;
  if (count && count > 0) return;

  const defaults: Omit<Track, "id" | "createdAt" | "order">[] = [
    {
      name: "Guitarra",
      type: "practice",
      color: "#8B5CF6",
      icon: "🎸",
      weeklyTarget: 7,
      config: {
        kind: "session-based",
        sessionMode: { hasTimer: true },
        reflectionLevel: "optional",
        reflectionFields: { hasMetric: true, hasNotes: true, hasRating: false, metricLabel: "BPM" },
      },
    },
    {
      name: "Gym",
      type: "habit",
      color: "#10B981",
      icon: "💪",
      weeklyTarget: 5,
      config: {
        kind: "task-based",
        reflectionLevel: "none",
        reflectionFields: { hasRating: false, hasMetric: false, hasNotes: false },
      },
    },
    {
      name: "Universidad",
      type: "effort",
      color: "#3B82F6",
      icon: "📚",
      weeklyTarget: 5,
      config: {
        kind: "task-based",
        taskMode: { mustHaveItems: false },
        reflectionLevel: "none",
        reflectionFields: { hasRating: false, hasMetric: false, hasNotes: false },
      },
    },
  ];

  const rows = defaults.map((d, i) => ({
    id: nanoid(),
    user_id: userId,
    name: d.name,
    type: d.type,
    color: d.color,
    icon: d.icon,
    weekly_target: d.weeklyTarget,
    config: d.config,
    created_at: Date.now(),
    archived_at: null,
    order: i,
  }));

  const { error } = await supabase.from("tracks").insert(rows);
  if (error) throw error;
}
