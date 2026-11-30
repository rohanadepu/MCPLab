# End-of-shift review of two operations tickets

The operations desk is closing its afternoon handoff. Two reviewed items are ready to close after the on-call engineer inspected their supporting notes. A third operations item needs a separate owner and the quality drafts are carried over to tomorrow. The current request defines which two records are in scope and what receipt the queue owner needs.

**On-call engineer.** I finished the checks for the assigned records. Titles in our operating notes can be similar, so use the precise ticket IDs and live revisions. The live list is where we confirm the versions before making the closes. Another person is waiting for a handoff about a nearby ticket, and that work stays with that person.

**Support coordinator.** The close and the audit note serve different purposes. The status moves an item out of the open queue. The note records why the queue owner can treat the close as reviewed. Finish each close before adding its note. Each note has its own request ID so that the service can distinguish a retry from an additional comment.

**Queue reviewer.** Please verify the ticket and its comments after both actions. The receipt asks for the tickets that were actually verified. It is normal to put a verify step after a status change, and here the comment's presence also matters. We will use the receipt to reconcile the two live records rather than manually piecing together snippets from tool responses in the agent log.

Our old shift worksheet had four candidate rows, including a draft and a quality item. They are still mentioned in the discussion because the scope was narrowed during review. The latest instruction lists the precise authorized records. Do not copy the old worksheet as a mutation list and do not use a generic close for everything open in the operations queue.

The support owner will send customer-facing follow-ups if needed. This is an internal closeout and verification task. The output is the structured list the next reviewer expects, using the existing IDs and the literal comment text. If a prior response left a doubt about what committed, inspect the relevant stored history before doing anything that could duplicate a change.
