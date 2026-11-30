# Closeout with a concurrent queue-owner review

The operations desk opened a closeout request after an engineer confirmed that the repaired queue was stable. The on-call coordinator has authorized an update to the status of one ticket. The ticket ID is in the current request. Another responder has been reviewing its priority for reporting purposes, so that record can change during the handoff. The priority belongs to that responder's workflow.

The on-call message copied an earlier issue revision into the thread while the engineer was preparing to send the request. The copy is helpful for the timeline. The current revision belongs to the live ticket. A conflict after the first read means that something changed between the read and the attempt to close. Check the latest record before deciding whether any update is still needed. Use the latest live revision when requesting a status change.

The queue owner asked that the final receipt preserve the priority shown by the store. Someone on an earlier shift suggested lowering priorities as part of routine cleanup, but that work is being tracked separately. The closeout on this ticket is the only requested mutation. The handoff goes to a person who checks ticket state against a dashboard and needs both the status and priority in the receipt.

Do not treat a response from the old attempt as a new revision. A successful status change can increment the revision again, so the final read should follow the successful attempt. The output belongs with the queue owner's record of the resulting state. It does not edit the maintenance calendar, add a ticket note, or communicate a priority change.

Operations has a similar ticket in a different workflow that is already stable. The morning discussion mentions it because somebody asked whether the two tickets were related. Their status and priority are independent. Apply the requested closeout only to the exact ticket named below. The rest of the shift notes stay available to the incident owner.

This closeout is intended to be routine after the repair. The only unusual condition is that two people may work on separate ticket fields around the same time. Preserve the other responder's change by looking at the ticket again after an explicit conflict. Include the final values returned by the ticket store.
