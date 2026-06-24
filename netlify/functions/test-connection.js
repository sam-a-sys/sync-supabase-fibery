const { getStore } = require('@netlify/blobs');

const FIBERY_DOMAIN = 'sam.fibery.io';
const FIBERY_TYPE = 'external sync/Idea collector cleaner'; // corrected casing per Fibery error message

exports.handler = async (event) => {
  const results = {
    fibery: null,
    supabase: null,
  };

  // ---- Test Fibery connection ----
  const FIBERY_TOKEN = process.env.FIBERY_API_TOKEN;
  const fiberyUrl = `https://${FIBERY_DOMAIN}/api/commands`;

  if (!FIBERY_TOKEN) {
    results.fibery = {
      ok: false,
      domain: FIBERY_DOMAIN,
      type: FIBERY_TYPE,
      urlReached: fiberyUrl,
      message: 'FIBERY_API_TOKEN is not set in environment variables.',
    };
  } else {
    try {
      const res = await fetch(fiberyUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Token ${FIBERY_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          {
            command: 'fibery.entity/query',
            args: {
              query: {
                'q/from': FIBERY_TYPE,
                'q/select': ['fibery/id'],
                'q/limit': 1,
              },
            },
          },
        ]),
      });

      const raw = await res.text();
      let parsed;
      let commandOk = false;
      let commandMessage = '';
      try {
        parsed = JSON.parse(raw);
        commandOk = res.ok && Array.isArray(parsed) && parsed[0]?.success === true;
        if (!commandOk) {
          commandMessage = parsed?.[0]?.result?.message || 'Fibery command reported failure.';
        }
      } catch (e) {
        commandMessage = 'Could not parse Fibery response.';
      }

      results.fibery = {
        ok: commandOk,
        domain: FIBERY_DOMAIN,
        type: FIBERY_TYPE,
        urlReached: fiberyUrl,
        httpStatus: res.status,
        message: commandOk
          ? `Connected. Type "${FIBERY_TYPE}" found and queryable.`
          : commandMessage,
        rawResponse: raw,
      };
    } catch (err) {
      results.fibery = {
        ok: false,
        domain: FIBERY_DOMAIN,
        type: FIBERY_TYPE,
        urlReached: fiberyUrl,
        message: `Request failed: ${err.message}`,
      };
    }
  }

  // ---- "Test" Supabase side ----
  // Note: this pipeline never calls Supabase directly — Supabase pushes
  // webhooks TO this site. So we can't ping Supabase's API for a sync
  // connection test the same way. Instead, we report whether we've ever
  // actually received a webhook call, which is the real signal that the
  // Supabase → Netlify link is working.
  try {
    const store = getStore('sync-logs');
    const lastRun = await store.get('last-run', { type: 'json' });

    if (lastRun) {
      results.supabase = {
        ok: true,
        message: 'A webhook from Supabase has been received before.',
        lastReceivedAt: lastRun.timestamp,
        lastStatus: lastRun.status,
        note: 'This confirms the Supabase webhook is configured and reaching this site. There is no separate Supabase API being called from this function — Supabase pushes data to us, we never pull from it.',
      };
    } else {
      results.supabase = {
        ok: false,
        message: 'No webhook from Supabase has been received yet.',
        note: 'Use "Send test row" to simulate one, or insert a real row in Supabase to confirm the webhook is wired correctly.',
      };
    }
  } catch (err) {
    results.supabase = {
      ok: false,
      message: `Could not read run log: ${err.message}`,
    };
  }

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(results),
  };
};
