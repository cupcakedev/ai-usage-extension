# Chrome Web Store listing

Chrome reads the localized name and summary from the uploaded package. The
English values below mirror the manifest messages. For each listing language,
paste the corresponding `store/<locale>/listing.md` into the dashboard's
detailed description field. The search notes under Keywords are for editors.

## Name

AI Usage Tracker for Claude Code & Codex

## Short Description

Check Claude usage and your ChatGPT plan’s Codex quota. See how much is left of each 5-hour or weekly limit and when it resets.

## Full Description

Check your Claude Code usage and Codex limits before starting a long coding task. Open the Chrome toolbar popup to see how much of your 5-hour session and weekly quota is left, and how long until each resets. If you switch between AI coding assistants, you can check their allowances in the same window.

How much Claude usage do I have left?

Sign in to claude.ai with the account you use for Claude Code. The Claude card shows the subscription usage shared by your chat and coding sessions. Compare the current session with the whole week. For example, a session with 80% remaining can sit alongside a weekly allowance with only 10% left. Each has its own reset timer. Turn on the model breakdown in settings to see separate Sonnet or Opus limits when your account reports them.

When does my Codex limit reset?

Sign in to ChatGPT with the account you use for Codex. Open the Codex card to check your plan’s usage windows and the countdown for each one. If your account has reset credits, the card also shows how many are available. Enable the detailed breakdown to see any additional limits your plan reports for a model or feature.

Keep your quota in view while you work

- Pin the extension to the Chrome toolbar. Its icon changes in 10% steps. Hover for the percentage or click for the full breakdown.
- Choose one provider to follow, or let the icon reflect the highest usage among your visible accounts. Pick the session window for a coding sprint or the weekly window to keep track of the rest of the week.
- On claude.ai and ChatGPT, expand the meter beside the message box to check usage as you write. Collapse it again to make room for the conversation.
- Switch between percentage used and percentage remaining. If one view says 72% used, the other shows 28% left.

What can I track alongside Claude and Codex?

- Cursor. Check your plan usage against the billing cycle. Accounts that report separate personal, pooled team or on-demand usage can display those figures in the detailed view.
- Kimi Code and MiniMax. Check the coding allowance left in your Kimi session or week. For MiniMax Token Plan, compare the usage windows reported for individual models.
- Xiaomi MiMo. View your prepaid balance and token plan usage when available. Choose which figures to keep on the card.
- GLM Coding Plan and Qwen Coding Plan. Check session and weekly quotas. GLM can use your z.ai session or an API key entered in settings.
- OpenCode Go. Connect your Console API key to see rolling, weekly and monthly usage, along with reported budgets and prepaid balance.

Getting started

Sign in to the services you use in the same Chrome profile, pin AI Usage Tracker and open the popup. Start with the two default cards or add providers in settings. A two-column layout lets you compare accounts, while a single column gives each card more room. Usage refreshes every five minutes by default. Set your own interval from one minute to 24 hours, or switch to manual refresh and check just before a task. The latest usage snapshot is cached in your browser.

Source code: https://github.com/cupcakedev/ai-usage-extension

## Category

Developer Tools

## Language

English (default)

## Keywords

The title addresses people looking for a Claude Code usage tracker, a Codex
usage tracker, or an AI usage tracker they already know by name. The summary
answers the next questions about the remaining 5-hour quota, the weekly usage
limit, and time until reset. The description relates narrower searches such as
Cursor plan usage and OpenCode Go monthly quota to the figures users can see.

## Single Purpose

Show the usage allowances, remaining quotas and reset times reported by the
user's supported AI accounts in Chrome.

## Justification Summary

The extension reads provider usage data and caches it locally for the popup,
toolbar icon and optional meters on Claude and ChatGPT. Most providers use the
user's existing session. OpenCode Go requires an API key and optional site
access. GLM can also use a key. When a user submits a problem report, the
extension sends the message and diagnostic context to PostHog. See the
[permission justifications](./permissions.md).
