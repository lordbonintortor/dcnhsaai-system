import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const owner = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";

before(async () => {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to anon,authenticated;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/202610270004_activity_reactions.sql", import.meta.url), "utf8"));
  await db.exec("grant select,insert,delete on public.activity_reactions to anon,authenticated");
  await db.query("insert into auth.users values ($1),($2)", [owner, other]);
});
after(async () => { await db.close(); });

async function asUser(id, run, role = "authenticated") {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? ""]);
  try { return await run(); }
  finally { await db.exec("reset role"); }
}

test("repeating a requested like keeps one like instead of toggling it off", async () => {
  await asUser(owner, async () => {
    for (let i = 0; i < 2; i++) {
      await db.query("insert into public.activity_reactions(activity_slug,user_id) values('activity',$1) on conflict(activity_slug,user_id) do nothing", [owner]);
    }
    assert.equal((await db.query("select * from public.activity_reactions where activity_slug='activity'")).rows.length, 1);
  });
});

test("signed-out readers can count reactions but cannot create one", async () => {
  await asUser(null, async () => {
    assert.equal((await db.query("select count(*)::int as count from public.activity_reactions")).rows[0].count, 1);
    await assert.rejects(db.query("insert into public.activity_reactions(activity_slug,user_id) values('anonymous',$1)", [owner]), /row-level security/);
  }, "anon");
});

test("a signed-in user cannot add or delete another member's like", async () => {
  await asUser(other, async () => {
    await assert.rejects(db.query("insert into public.activity_reactions(activity_slug,user_id) values('forged',$1)", [owner]), /row-level security/);
    await db.query("delete from public.activity_reactions where user_id=$1", [owner]);
    assert.equal((await db.query("select * from public.activity_reactions where user_id=$1", [owner])).rows.length, 1);
  });
});

test("repeating an unlike stays unliked", async () => {
  await asUser(owner, async () => {
    for (let i = 0; i < 2; i++) await db.query("delete from public.activity_reactions where activity_slug='activity' and user_id=$1", [owner]);
    assert.equal((await db.query("select * from public.activity_reactions where activity_slug='activity'")).rows.length, 0);
  });
});
