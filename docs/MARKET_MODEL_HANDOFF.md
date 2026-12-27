# Market model handoff

Use the existing authenticated `consumer_model_get` tool when a task needs
source-local audience research. Select the model and version explicitly.
Without `handoff` the tool retains its existing full-model response.

For a bounded internal handoff, pass an exact version and one to five case IDs.
For example, the following is an illustrative request, with synthetic IDs.

```json
{
  "id": "example-consumer",
  "version": "0.2",
  "handoff": {
    "destination": "sites",
    "caseIds": ["case-01"]
  }
}
```

The response contains the canonical model ID, version and revision, selected
cases, source URLs and dates, actions, limits, and relevant application
hypotheses. Missing provenance is flagged. A case is local to its source and
does not establish a population rate or a causal relationship. Historical
versions remain identifiable. The projection is read-only and does not change
operator records or authorize publication.

For an executable Skill that declares an active consumer-model resource,
`chat_skill_get` also accepts `consumerModelId`, `consumerModelVersion`
and `consumerModelHandoff` with the same destination and case IDs. The
projection is returned alongside the Skill's resource dependencies. Use
execution mode with relations enabled. A Skill without an active resource
cannot claim that it used the model.

## Use in existing workflows

| Destination | Carry into the existing record | Check separately |
| --- | --- | --- |
| keywords | `consumerModelIds`, plus version, cases and decision in `evidence` | Search demand, SERP and canonical intent |
| sites | Source URL in `sourceObservations`, model version and comparison in `hypothesis`, rejection rule in `falsification` | Existing quality and publication checks |
| social | Versioned reference in strategy `evidence`, comparison in `test` | Current account character, fixed-age reach and actual click data |
| video | Version and source in the existing brief, with a concrete opening and comparison | Rights, retention, destination clicks and publication approval |
| affiliate | Version and decision in the research brief | Actual program, site, listing conditions and commission |
| alchemy | Version and case limits in the existing proposal | Buyer, payment route, costs and existing approval gates |
| learning | Version and decision in the editorial brief | Learning outcomes, optional practice and separate sales data |
| curio | Version and limits in the editorial brief where relevant | Personal preference and audience response remain separate |
| measurement | Version and source in the evaluation record | Actual dates, units, missing values, receipts and costs |

Use the destination's actual schema. Field suggestions are instructions for the
operator, not automatic writes. Keep private research in internal records.
Do not copy it into public content or send it to external services.

Compare a baseline with the model-informed decision, recording what changed
and what would disprove it. Separate impressions, visits, product clicks,
orders, approvals and payments. Do not fill missing measurements with zero or
attribute a sale to a page without supporting evidence.
