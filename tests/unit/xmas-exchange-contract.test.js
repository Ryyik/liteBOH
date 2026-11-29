import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, stripComments } from '../helpers/source.js';

const migration = readFileSync(
  resolve(import.meta.dirname, '../../supabase/migrations/2026112302_xmas_exchange.sql'),
  'utf8',
);

const sqlFunction = (name) => {
  const start = migration.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`missing function: ${name}`);
  const body = migration.indexOf('\nas $$', start);
  const end = migration.indexOf('\n$$;', body);
  if (body < start || end < body) throw new Error(`incomplete function: ${name}`);
  return flattenSource(stripComments(migration.slice(body + '\nas $$'.length, end)));
};

describe('xmas exchange backend contract', () => {
  it('hidden rosters return NOT_VISIBLE to non-admins before reading participants', () => {
    const body = sqlFunction('xmas_roster');
    const guard = body.match(
      /ifnotv_event\.is_visibleandnotpublic\.current_user_is_admin\(\)then(.*?)endif;/i,
    )?.[1];

    expect(guard).toBeDefined();
    expect(guard).toContain("'ok',false,'code','NOT_VISIBLE'");
    expect(guard).not.toContain("'participants'");
    expect(body.indexOf('ifnotv_event.is_visible')).toBeLessThan(
      body.indexOf('selectcoalesce(jsonb_agg(itemorderbyslot)'),
    );
  });

  it('saving a revealed event back into an earlier state clears matches and reveal metadata', () => {
    const body = sqlFunction('xmas_admin_save_event');
    const reopened = body.match(
      /ifv_before\.status='revealed'andv_after\.status<>'revealed'then(.*?)endif;/i,
    )?.[1];

    expect(reopened).toBeDefined();
    expect(reopened).toContain('deletefrompublic.xmas_exchange_matcheswhereevent_id=v_after.id;');
    expect(reopened).toContain('revealed_at=null');
  });

  it('removing a participant clears stale matches and reopens a revealed round for redraw', () => {
    const body = sqlFunction('xmas_admin_remove_participant');
    const participantUpdate = body.indexOf(
      "updatepublic.xmas_exchange_participantssetstatus='left',left_at=now()",
    );
    const matchCleanup = body.indexOf(
      'deletefrompublic.xmas_exchange_matcheswhereevent_id=v_event.id;',
      participantUpdate,
    );

    expect(participantUpdate).toBeGreaterThan(-1);
    expect(matchCleanup).toBeGreaterThan(participantUpdate);
    const cleanup = body.slice(
      matchCleanup,
      body.indexOf('performpublic.log_admin_action', matchCleanup),
    );
    expect(cleanup).toContain("casewhenstatus='revealed'then'closed'elsestatusend");
    expect(cleanup).toContain('revealed_at=null');
  });

  it('a user who left cannot resolve an old result for themselves', () => {
    const body = sqlFunction('xmas_my_result');
    const start = body.indexOf('selectm.*intov_row');
    const end = body.indexOf('ifnotfoundthen', start);
    const lookup = body.slice(start, end);

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(lookup).toContain('joinpublic.xmas_exchange_participantspa');
    expect(lookup).toContain("pa.status='joined'");
  });

  it('a result never resolves a partner who has left', () => {
    const body = sqlFunction('xmas_my_result');
    const start = body.indexOf('selectjsonb_build_object(');
    const into = body.indexOf('intov_partner', start);
    const end = body.indexOf(';', into);
    const lookup = body.slice(start, end + 1);

    expect(start).toBeGreaterThan(-1);
    expect(into).toBeGreaterThan(start);
    expect(end).toBeGreaterThan(into);
    expect(lookup).toContain('p.id=v_row.b_user_id');
    expect(lookup).toMatch(
      /exists\(select1frompublic\.xmas_exchange_participants[^)]*where[^)]*status='joined'/i,
    );
  });

  it('one joined participant receives an official fallback and the event becomes revealed', () => {
    const body = sqlFunction('xmas_draw_internal');

    expect(body).toContain('ifv_count=0thenreturn0;endif;');
    expect(body).not.toContain('ifv_count<2thenreturn0;endif;');
    const fallback = body.indexOf('ifv_count%2=1then');
    const reveal = body.indexOf("setstatus='revealed',revealed_at=coalesce(revealed_at,now())");
    expect(fallback).toBeGreaterThan(-1);
    expect(body.slice(fallback, reveal)).toContain('values(p_event_id,v_ids[v_count],null);');
    expect(reveal).toBeGreaterThan(fallback);
  });
});
