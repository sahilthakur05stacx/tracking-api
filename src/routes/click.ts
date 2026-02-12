import { Router, Request, Response } from 'express';
import { supabase } from '../lib/supabase';
import { getClientInfo, getDeviceType } from '../lib/geo';

const router = Router();

// GET /t/c/:tracking_id/:link_id - Track link click and redirect
router.get('/:tracking_id/:link_id', async (req: Request, res: Response) => {
  try {
    const { tracking_id, link_id } = req.params;

    if (!tracking_id || !link_id) {
      res.status(400).send('Invalid tracking URL');
      return;
    }

    // Get tracked link
    const { data: trackedLink, error } = await supabase
      .from('tracked_links')
      .select('id, original_url, organization_id, email_log_id')
      .eq('tracking_id', tracking_id)
      .eq('link_id', link_id)
      .single();

    if (error || !trackedLink) {
      res.status(404).send('Link not found');
      return;
    }

    // Get client info
    const { userAgent, geo } = getClientInfo(req);
    const deviceType = getDeviceType(userAgent);

    // Increment click counts
    await supabase.rpc('increment_click_count', { p_tracking_id: tracking_id });
    await supabase.rpc('increment_link_click_count', {
      p_tracking_id: tracking_id,
      p_link_id: link_id,
    });

    // Record click in link_clicks table
    await supabase.from('link_clicks').insert({
      organization_id: trackedLink.organization_id,
      tracked_link_id: trackedLink.id,
      email_log_id: trackedLink.email_log_id,
      tracking_id,
      user_agent: userAgent,
      ip_address: geo.ip_address,
      ip_country: geo.ip_country,
      ip_city: geo.ip_city,
      device_type: deviceType,
    });

    // Fetch email_log for campaign/contact details
    let campaignId: string | null = null;
    let contactId: string | null = null;
    let contactEmail: string | null = null;
    let contactName: string | null = null;
    let campaignName: string | null = null;
    let senderEmail: string | null = null;
    let senderName: string | null = null;

    if (trackedLink.email_log_id) {
      const { data: emailLog } = await supabase
        .from('email_logs')
        .select('campaign_id, contact_id')
        .eq('id', trackedLink.email_log_id)
        .single();
      if (emailLog) {
        campaignId = emailLog.campaign_id;
        contactId = emailLog.contact_id;

        if (contactId) {
          const { data: contact } = await supabase
            .from('contacts')
            .select('email, full_name')
            .eq('id', contactId)
            .single();
          if (contact) {
            contactEmail = contact.email;
            contactName = contact.full_name;
          }
        }

        if (campaignId) {
          const { data: campaign } = await supabase
            .from('campaigns')
            .select('name, sender')
            .eq('id', campaignId)
            .single();
          if (campaign) {
            campaignName = campaign.name;
            const sender = campaign.sender as { name?: string; email?: string } | null;
            senderEmail = sender?.email || null;
            senderName = sender?.name || null;
          }
        }
      }
    }

    // Record click event
    await supabase.from('email_events').insert({
      organization_id: trackedLink.organization_id,
      email_log_id: trackedLink.email_log_id,
      campaign_id: campaignId,
      contact_id: contactId,
      tracking_id,
      contact_email: contactEmail,
      contact_name: contactName,
      campaign_name: campaignName,
      sender_email: senderEmail,
      sender_name: senderName,
      user_agent: userAgent,
      ip_address: geo.ip_address,
      ip_country: geo.ip_country || null,
      ip_city: geo.ip_city || null,
      event_type: 'email_clicked',
      event_data: {
        tracking_id,
        link_id,
        original_url: trackedLink.original_url,
        user_agent: userAgent,
        ip_address: geo.ip_address,
        device_type: deviceType,
      },
    });

    // Redirect to original URL
    res.redirect(302, trackedLink.original_url);
  } catch (error) {
    console.error('Error tracking click:', error);
    res.status(500).send('Error processing request');
  }
});

export default router;
