import { Router, Request, Response } from 'express';
import { supabase } from '../lib/supabase';
import { requireApiKey } from '../lib/auth';

const router = Router();

interface UpdateTrackingRequest {
  status: 'sent' | 'delivered' | 'failed';
  sent_at?: string;
  esp_message_id?: string;
  esp_provider?: string;
}

// PUT /track/:tracking_id - Update tracking record after email is sent
router.put('/:tracking_id', requireApiKey, async (req: Request, res: Response) => {
  try {
    const { tracking_id } = req.params;
    const { status, sent_at, esp_message_id, esp_provider } = req.body as UpdateTrackingRequest;

    if (!tracking_id) {
      res.status(400).json({ error: 'tracking_id is required' });
      return;
    }

    if (!status) {
      res.status(400).json({ error: 'status is required' });
      return;
    }

    // Find email_log by tracking_id
    const { data: emailLog, error: fetchError } = await supabase
      .from('email_logs')
      .select('id, campaign_id, contact_id')
      .eq('tracking_id', tracking_id)
      .single();

    if (fetchError || !emailLog) {
      res.status(404).json({ error: 'Tracking ID not found' });
      return;
    }

    // Update email_log
    const updateData: Record<string, unknown> = {
      status,
    };

    if (sent_at) {
      updateData.sent_at = sent_at;
    }

    if (esp_message_id) {
      updateData.esp_message_id = esp_message_id;
    }

    if (esp_provider) {
      updateData.esp_provider = esp_provider;
    }

    const { error: updateError } = await supabase
      .from('email_logs')
      .update(updateData)
      .eq('tracking_id', tracking_id);

    if (updateError) {
      console.error('Error updating email_log:', updateError);
      res.status(500).json({ error: 'Failed to update tracking record' });
      return;
    }

    // Update campaign_recipients status if campaign exists
    if (emailLog.campaign_id && emailLog.contact_id) {
      const { error: recipientError } = await supabase
        .from('campaign_recipients')
        .update({ status: status === 'sent' ? 'sent' : status })
        .eq('campaign_id', emailLog.campaign_id)
        .eq('contact_id', emailLog.contact_id);

      if (recipientError) {
        console.error('Error updating campaign_recipient:', recipientError);
        // Don't fail the request, just log the error
      }
    }

    // Record sent event in email_events
    if (status === 'sent') {
      const { data: orgData } = await supabase
        .from('email_logs')
        .select('organization_id, contact_email, contact_name')
        .eq('tracking_id', tracking_id)
        .single();

      if (orgData) {
        await supabase.from('email_events').insert({
          organization_id: orgData.organization_id,
          email_log_id: emailLog.id,
          campaign_id: emailLog.campaign_id,
          event_type: 'email_sent',
          contact_email: orgData.contact_email,
          contact_name: orgData.contact_name,
          event_data: {
            tracking_id,
            esp_message_id,
            esp_provider,
          },
        });
      }
    }

    res.json({
      success: true,
      tracking_id,
    });
  } catch (error) {
    console.error('Error updating tracking record:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
