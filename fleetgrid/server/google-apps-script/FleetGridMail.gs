/**
 * FleetGrid HTTPS email relay for Render Free.
 *
 * Deploy as a Google Apps Script Web App:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Set Script Property FLEETGRID_MAIL_SECRET to the same random secret
 * stored in Render as GMAIL_APPS_SCRIPT_SECRET.
 */

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) return json_({ ok: false, error: 'EMPTY_REQUEST' });

    const payload = JSON.parse(raw);
    const expectedSecret = PropertiesService.getScriptProperties()
      .getProperty('FLEETGRID_MAIL_SECRET');

    if (!expectedSecret || !payload.secret || payload.secret !== expectedSecret) {
      return json_({ ok: false, error: 'UNAUTHORIZED' });
    }

    const to = String(payload.to || '').trim();
    const subject = String(payload.subject || '').trim();
    const body = String(payload.text || '');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return json_({ ok: false, error: 'INVALID_RECIPIENT' });
    }
    if (!subject || subject.length > 250 || !body || body.length > 180000) {
      return json_({ ok: false, error: 'INVALID_MESSAGE' });
    }

    const remaining = MailApp.getRemainingDailyQuota();
    if (remaining < 1) {
      return json_({ ok: false, error: 'DAILY_EMAIL_QUOTA_EXHAUSTED' });
    }

    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: body,
      name: 'FleetGrid'
    });

    return json_({ ok: true });
  } catch (err) {
    // Never log recipient addresses, message bodies, or shared secrets.
    console.error('FleetGrid mail relay error: ' +
      (err && err.message ? String(err.message).slice(0, 160) : 'UNKNOWN'));
    return json_({ ok: false, error: 'MAIL_SEND_FAILED' });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
