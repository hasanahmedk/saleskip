/** Reference text served by the `get_setup_guide` tool. */

const AUTOMATIONS = `AUTOMATIONS
An automation = one trigger + (optional) conditions + ordered actions ("steps").

trigger_type and trigger_config:
- new_message_received {}                 every inbound message
- first_inbound_message {}                a contact's first ever message
- keyword_match { keywords: string[], match_type: "exact"|"contains"|"word", case_sensitive?: boolean }
- new_contact_created {}
- conversation_assigned {}
- tag_added { tag_id }                    use list_tags for ids
- time_based { schedule: "HH:mm" or cron, timezone?: "Asia/Dubai" }
- interactive_reply { reply_ids: string[] }   a button / list row was tapped

steps: array of { step_type, step_config, branches? }. step_type and step_config:
- send_message { text }                   text may use {{ message.text }}, {{ vars.x }}
- send_buttons { kind:"buttons", body: string, header?, footer?, buttons:[{id,title<=20 chars}] (1-3), wait_for_reply?: boolean }
- send_list { kind:"list", body: string, header?, footer?, button_label, sections:[{title?, rows:[{id,title<=24,description?}]}] (1-10 rows total), wait_for_reply?: boolean }
- send_template { template_name, language?, variables?: {"1": "text"} }  approved WhatsApp template
- add_tag / remove_tag { tag_id }
- assign_conversation { mode: "specific"|"round_robin", agent_id? }
- update_contact_field { field: "name"|"email"|"company"|"custom:<id>", value }
- create_deal { pipeline_id, stage_id, title, value? }
- wait { amount, unit: "minutes"|"hours"|"days" }
- condition { subject: "contact_field"|"tag_presence"|"message_content"|"time_of_day", operand?, value?, timezone? }
    carries its children as branches: { yes: [steps], no: [steps] }
- send_webhook { url, headers?, body_template? }
- close_conversation {}

Workflow: list_automation_templates for ready-made ones, create_automation (starts as a draft unless is_active=true;
activation is validated and returns the list of issues if something is incomplete), then set_automation_active.`

const FLOWS = `FLOWS
A flow = scripted conversation made of nodes. Each node has node_key (unique string), node_type, config.
Nodes point to the next one by key. Set entry_node_id to the key of the "start" node.

trigger_type: "keyword" { keywords: string[], match_type?: "exact"|"contains" } | "first_inbound_message" {} | "manual" {}

node_type and config:
- start { next_node_key }
- send_message { text, next_node_key }
- send_buttons { text, header_text?, footer_text?, buttons:[{reply_id,title,next_node_key}] }  max 3 buttons
- send_list { text, button_label, header_text?, footer_text?, sections:[{title?, rows:[{reply_id,title,description?,next_node_key}]}] }
- send_media { media_type:"image"|"video"|"document", media_url (https), caption?, filename?, next_node_key }
- collect_input { prompt_text, var_key, validation?: "any"|"email"|"phone"|"regex", regex?, next_node_key }
- condition { subject:"var"|"tag"|"contact_field", subject_key, operator:"equals"|"contains"|"present"|"absent", value?, true_next, false_next }
- set_tag { mode:"add"|"remove", tag_id, next_node_key }
- handoff { note?, assign_to? }           hands the chat to a person, ends the run
- end {}

Workflow: list_flow_templates, create_flow (name + trigger, optionally template_slug or full nodes), update_flow to
replace the nodes, then set_flow_status "active" (validated; returns issues). Drafts may be incomplete.`

const AGENTS = `AI AGENTS
Agents answer customers. role "responder" talks to customers; the first active responder (lowest priority number)
whose rules match answers; rules = { keywords?: string[], tag_ids?: string[] }, empty = answers everything.
role "specialist" never talks to customers; responders ask specialists through delegate_agent_ids.
This server can read agents and edit name, description, system_prompt, is_active, priority, rules, role,
delegate_agent_ids, mcp_server_ids and the max replies per conversation. It cannot create agents or change provider,
model or API key (those hold secrets: set them in the app, Agents tab).`

export const GUIDE: Record<string, string> = {
  automations: AUTOMATIONS,
  flows: FLOWS,
  agents: AGENTS,
}

export const GUIDE_ALL = [AUTOMATIONS, FLOWS, AGENTS].join('\n\n')
