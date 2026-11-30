# Product rollout follow-up

The product team is checking dismissals from a guided onboarding experience and a help panel during a review of how often people close these surfaces. The analytics coordinator pasted a short thread from the business review and some background for the person taking the lookup. The two cohorts for this request are named at the end. The same dashboard shows additional segments and variants, which the reviewer will handle in other tasks.

There are several possible metrics in the product workspace. The review owner is asking for counts of event records named dismiss. This is a simple event count. If a person closed a panel more than once, each dismiss record should contribute. The review is not asking for unique users, a dashboard conversion rate, or the count of any other event such as activate or view. The output is a map keyed by the exact cohort IDs.

**Analyst note.** Some records contain a long diagnostic detail because the collector reconciles client and warehouse timestamps. That detail can be useful when debugging which instance created a record. For this request the event field is sufficient. Read the session events and count matching records. Do not count a record merely because its detail mentions a dismissal in a sentence. The event name must match exactly. Keep both cohort counts in the result even if one is zero.

**Review owner.** The archive has a red-yellow-green summary from last week's review. It mentions a test called help panel follow-up whose naming was reused in experiments. Ignore the archived counts for this lookup. They are from a different window and might have deduplicated repeated dismissals out of an earlier chart. We want the cohort event records currently available for the two exact cohorts.

**Product support.** A customer asked whether they can turn off the onboarding prompts, so we added a reference to the count in the notes for next week. This request only supplies the two counts. The product owner handles customer feedback separately and will open a backlog item if it needs a design change. No configuration edits or messages are requested in this handoff. The export goes to a reviewer who knows the reporting context.

The review packet contains two screenshots showing different cohort labels for the same time frame. One was from the dashboard before the cohort labels were cleaned up. The exact IDs below identify the required records irrespective of the screenshot caption. Preserve those IDs in the response so the dashboard owner can match each number against the corresponding export row. No percentages or denominators are needed.

The next business review wants a consistent format across recurring lookups. The owner will stitch this output together with signups and visits from other tasks. Keeping records and users distinct will prevent a common mistake in interpretation. Provide counts of the matching event records from the two cohorts specified in the request.
