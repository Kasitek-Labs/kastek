---
title: Campaigns
description: Create WhatsApp templates, choose an audience, and launch or schedule a Ripple campaign.
---

# Campaigns

**Campaigns** sends approved WhatsApp message templates to a contact list. The workflow has two parts: create or sync a WhatsApp template, then create and launch a campaign that uses it.

## Prerequisites

- A connected WhatsApp account with a valid WABA, phone number and webhook subscription.
- An approved WhatsApp message template.
- A contact list with contacts you are allowed to message.
- Access to the Campaigns area in your workspace.

## Create a WhatsApp template

1. Open **Campaigns → Templates**.
2. Select **New template**.
3. Choose the **Category** and **Account**.
4. Choose the **Language**.
5. Enter a template name, optional header and footer, and the message body with variables such as `{{1}}`.
6. Add any buttons the template should support.
7. Select **Submit template**.

Templates are reviewed by the provider. **Pending** templates cannot be used until approved. Use the status tabs to find **Approved**, **Pending**, **Rejected** and **Disabled** templates. Use the sync control when you have more than one WhatsApp account.

## Create a campaign

1. Open **Campaigns** and select **New campaign**.
2. Under **Campaign details**, enter a name and choose the WhatsApp connection.
3. Under **Choose audience**, choose a contact list and review or adjust the selected contacts.
4. Under **Compose message**, choose an approved template and confirm its variables.
5. Under **Review campaign**, check the recipient count, message preview and schedule.
6. Choose **Send now** or **Schedule campaign**.

**Expected result:** the campaign appears in the Campaigns table with its status, recipient count, delivered count and scheduled time. Open the campaign to see per-recipient status.

## Track and recover a campaign

Open a campaign to review its summary and recipients. Use the recipient tabs to focus on **Failed** or **Skipped** recipients, or search by name or phone.

- **Retry failed** retries recipients whose send failed, where the provider allows it.
- **Cancel campaign** stops a scheduled or in-progress campaign where the action is available.
- To send to a later batch of contacts, select recipients and queue the next batch from the campaign detail.

A recipient can be **Pending**, **Queued**, **Processing**, **Sent**, **Delivered**, **Read**, **Failed**, **Blocked**, **Skipped** or **Unsubscribed**. Delivery and read states depend on the provider and the recipient's privacy settings.

## If a campaign cannot launch

- Confirm the WhatsApp connection is healthy on [Connections](/ripple/operations/social-connections/).
- Confirm the template is **Approved**, not pending or rejected.
- Confirm the contact list has opted-in recipients you are allowed to contact.
- Confirm the campaign has at least one selected recipient and a future schedule time when scheduling.
