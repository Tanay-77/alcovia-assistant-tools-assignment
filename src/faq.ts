import faqs from '../data/faqs.json' with { type: 'json' }

const latest = new Map<string, (typeof faqs)[number]>()
for (const faq of faqs) {
  const previous = latest.get(faq.question)
  if (!previous || previous.updated_at < faq.updated_at) latest.set(faq.question, faq)
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function search(query: string, coach: boolean) {
  const q = normalize(query)
  const session = /\b(sessions?|appointments?|class(es)?|check ins?)\b/.test(q)
  const programme = /\b(alcovia|program(me)?|enroll?(ment|ing)?|join)\b/.test(q)
  const moving = /\b(reschedul\w*|move|shift|postpone|push back|notice)\b/.test(q)
  const tracking = /\btrack(ing)? (my |student )?milestones?\b/.test(q)
  const reports =
    /\b(progress|monthly) (reports?|updates?)\b/.test(q) ||
    (/\bparents?\b/.test(q) && /\b(reports?|updates?)\b/.test(q))
  const appLink = /\bapp\b/.test(q) && /\b(download|install|link)\b/.test(q)

  // Specific phrases can stand alone. Pair broader terms with their subject.
  const topics: Record<string, boolean> = {
    F001:
      /\b(what is (the )?(alcovia|program(me)?)$|age range|eligibility)\b/.test(q) ||
      /\bhow long (is|does) (the )?(alcovia )?program(me)?\b/.test(q) ||
      (programme && /\b(ages?|how old|eligible)\b/.test(q)),
    F004:
      (session || /\bmentor\b/.test(q)) &&
      !moving &&
      !/\bchange\b/.test(q) &&
      /\b(long|length|duration|minutes)\b/.test(q),
    F005:
      /\bno show\b/.test(q) ||
      (session &&
        /\b(miss(ed|es|ing)?|(do not|don t|didn t) show up|(cannot|can t|unable to) attend)\b/.test(
          q,
        )),
    F006:
      /\bcoach(es)?\b/.test(q) &&
      /\b(contact|messages?|reach|talk|reply|replies|respond|response)\b/.test(q),
    F007: reports,
    F008: appLink,
    F009: /\bworkshops?\b/.test(q),
    F010:
      /\bmentor\b/.test(q) &&
      !session &&
      !/\btiming\b/.test(q) &&
      /\b(change|switch|replace|different|new|another|reassign\w*)\b/.test(q),
    F011:
      /\b(paus\w*|freeze|put on hold)\b/.test(q) ||
      (programme && /\b(on hold|suspend|suspension)\b/.test(q)),
    F012: /\broadmaps?\b/.test(q) || (!tracking && /\bmilestones?\b/.test(q)),
    F013: !reports && (tracking || /\bprogress\b/.test(q)),
    F014:
      /\b(payments?|upi|instal+ments?|net ?banking|(debit|credit) cards?)\b/.test(q) ||
      /\bpay (for )?(the |my )?(fees?|program(me)?)\b/.test(q) ||
      /\bpay($| (online|by|via|in|using|with|options?|methods?)\b)/.test(q),
    F015:
      /\b(siblings?|second child|family discount|^discounts?$)\b/.test(q) ||
      (/\b(two|both|multiple) (children|kids)\b/.test(q) &&
        /\b(discounts?|fee reduction)\b/.test(q)),
    F016: /\b(^winter$|winter (break|vacation)|holidays?|^break$|break dates)\b/.test(q),
    F017:
      /\b(reschedul\w*|notice period)\b/.test(q) ||
      (session &&
        (moving ||
          /\bchange (the |my |a )?(mentor )?(session|class|appointment|timing|time)\b/.test(q))),
    F018: /\b(refund\w*|money back)\b/.test(q),
    F019:
      /\b(privacy|personal information|student data)\b/.test(q) ||
      (/\b(data|information|records|details)\b/.test(q) &&
        /\b(who (can (see|view|read)|sees)|access|protected|visible|shared)\b/.test(q)),
    F020: /\b(retention|renewal|coach discount)\b/.test(q),
    F021: /\b(escalat\w*|sla)\b/.test(q),
    F022: !appLink && /\b(whatsapp|support hours)\b/.test(q),
    F023: /\b(certificat\w*|portfolio)\b/.test(q),
    F024: /\b(universit\w*|college|applications?|admissions?)\b/.test(q),
  }
  const matches = [...latest.values()].filter(
    (f) => (f.audience === 'all' || coach) && (normalize(f.question) === q || topics[f.faq_id]),
  )
  const score = (question: string) =>
    question
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 3 && q.includes(word)).length
  return matches
    .sort((a, b) => score(b.question) - score(a.question))
    .map(({ faq_id, question, answer, updated_at }) => ({ faq_id, question, answer, updated_at }))
}
