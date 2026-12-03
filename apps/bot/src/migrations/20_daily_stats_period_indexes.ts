import {Kysely} from "kysely";

// Indexes for the year/month views. The PK (guild_id, user_id, day_timestamp)
// covers per-guild reads; these cover per-user reads across every guild
// (global profile) and bot-wide reads by date range (bot admin).
export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createIndex("daily_stats_user_day")
        .ifNotExists()
        .on("daily_stats")
        .columns(["user_id", "day_timestamp"])
        .execute();

    await db.schema
        .createIndex("daily_stats_day")
        .ifNotExists()
        .on("daily_stats")
        .column("day_timestamp")
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropIndex("daily_stats_day").ifExists().execute();
    await db.schema.dropIndex("daily_stats_user_day").ifExists().execute();
}
