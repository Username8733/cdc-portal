(() => {
  const main = document.querySelector("main"),
    { page, model, staff } = main.dataset,
    en = document.documentElement.lang === "en",
    L = (sv, english) => (en ? english : sv);
  const topics = {
    tlp: [
      "Informationsdelning",
      "Sharing information",
      "TLP anger hur uppgifter får delas. RED begränsar läsning till namngivna interna konton.",
      "TLP sets sharing boundaries. RED limits reading to named staff accounts.",
      "Kontrollera läsare och förvaltare före ändring. Grupper ger ingen RED-åtkomst. En tidigare hämtad kopia kan inte återkallas.",
      "Check readers and the steward before changing access. Groups never grant RED access. Previously downloaded copies cannot be recalled.",
    ],
    severity: [
      "Allvarlighetsgrad",
      "Severity",
      "Beskriv konsekvensen för verksamheten. Bedöm omfattning och vilka tjänster som påverkas.",
      "Describe business impact. Consider scope and affected services.",
      "Flera drabbade system kan motivera en ny bedömning. Kontrollera tidsmålen i ärendet när nivån ändras.",
      "Several affected systems may warrant a reassessment. Review the case deadlines after changing the level.",
    ],
    priority: [
      "Prioritet",
      "Priority",
      "Prioriteten styr arbetsordningen. Bedöm hur brådskande nästa insats är.",
      "Priority orders the work. Consider how urgently the next action is needed.",
      "Dokumentera vad som behöver göras först. Ange påverkan separat under allvarlighetsgrad.",
      "Record what needs doing first. Describe impact separately under severity.",
    ],
    sla: [
      "SLA och OLA",
      "SLA and OLA",
      "SLA beskriver kundens avtalade tidsmål. OLA gäller interna åtaganden mellan team.",
      "An SLA sets customer service targets. An OLA covers commitments between teams.",
      "Kontrollera tiden för första svar och lösning var för sig. Vid risk för försening, kontakta ansvarig enligt eskaleringsvägen.",
      "Review first response and resolution separately. If a target is at risk, contact the owner through the escalation path.",
    ],
    pause: [
      "Paus och eskalering",
      "Pause and escalation",
      "Pausa bara den klocka som avtalet tillåter och ange varför.",
      "Pause only a clock covered by the policy and state why.",
      "Ange vad ni väntar på. Återuppta mätningen när hindret försvinner och kontrollera resterande tid och eskalering.",
      "Record the dependency. Resume timing once it clears and check remaining time and escalation.",
    ],
    mandate: [
      "Responsmandat",
      "Response authority",
      "Kontrollera vilka åtgärder kunden godkänt innan ni agerar.",
      "Check which actions the customer has authorised before acting.",
      "Kontrollera tjänst, giltighet och beslut. Om godkännande krävs, dokumentera beslut och beslutsfattare innan åtgärden utförs.",
      "Check service, validity and decision. Where approval is required, record the decision and approver before acting.",
    ],
    people: [
      "Deltagare och kopior",
      "Participants and copies",
      "Sök efter ett konto och välj en träff. En tagg eller kopia ger ingen extra läsrätt.",
      "Search for an account and choose a result. Tags and copies grant no additional access.",
      "Använd piltangenter och Enter eller tryck på namnet. Ta bort ett val med ×. Externa adresser registreras separat och ger ingen åtkomst.",
      "Use the arrow keys and Enter or tap a name. Remove a selection with ×. External addresses are recorded separately and grant no access.",
    ],
    comment: [
      "Kommentarens mottagare",
      "Comment audience",
      "Interna anteckningar är avsedda för CDC. Ett portalsvar visas för behöriga kundkonton.",
      "Internal notes are for CDC. Portal replies are visible to authorised customer accounts.",
      "Granska kanal, innehåll och bilagornas synlighet innan du skickar. Lägg intern analys i en egen anteckning.",
      "Review the channel, content and file visibility before sending. Keep internal analysis in a separate note.",
    ],
    roles: [
      "Roller och rättigheter",
      "Roles and permissions",
      "Roller ger grundrättigheter. Personliga undantag kan ändra den effektiva åtkomsten.",
      "Roles provide baseline permissions. Personal overrides can change effective access.",
      "Granska medlemskap och effektiva rättigheter för kontot. Återgå till Ärv för att låta underliggande regler styra igen.",
      "Review memberships and effective access for the account. Select Inherit to return to the underlying rules.",
    ],
    groups: [
      "Gruppmedlemskap",
      "Group membership",
      "Gruppens direkta rättigheter läggs till medlemmarnas rättigheter inom deras egen omfattning.",
      "Direct group permissions extend member permissions within each member’s own scope.",
      "Kontrollera källan i medlemmens effektiva rättigheter. Att ta bort medlemskapet kan lämna kvar åtkomst genom andra roller och grupper.",
      "Check the source in the member’s effective permissions. Removing membership may leave access through other roles and groups.",
    ],
    scope: [
      "Kundomfattning",
      "Customer scope",
      "Omfattningen begränsar vilka kunder och uppdrag kontot får arbeta med.",
      "Scope limits which customers and assignments the account can work with.",
      "C01:* avser samtliga uppdrag hos C01. C01:IRT avser bara IRT där. Kontrollera även att kontot har rätt funktion.",
      "C01:* covers every assignment for C01. C01:IRT covers only IRT there. Also check the account has the required permission.",
    ],
    major: [
      "Ledning vid större incident",
      "Major incident command",
      "Utse en incidentledare och en annan behörig ersättare. Samordna arbetet i huvudärendet.",
      "Choose a commander and a different authorised deputy. Coordinate work in the parent case.",
      "Skilj bekräftade fakta från hypoteser. Dokumentera påverkan, beslut och tid för nästa uppdatering. Kontrollera att deltagarna kan läsa ärendet.",
      "Separate facts from hypotheses. Record impact, decisions and the next update time. Check that participants can read the case.",
    ],
    ioc: [
      "Indikatorer och tillförlitlighet",
      "Indicators and confidence",
      "En IoC är ett tekniskt spår. Confidence anger hur tillförlitlig bedömningen är på skalan 0–100.",
      "An IoC is a technical observable. Confidence rates the reliability of the assessment from 0 to 100.",
      "Granska källan och ärendets sammanhang innan du ändrar bedömningen. Ett högt värde beskriver säkerheten i bedömningen, oavsett konsekvens.",
      "Review the source and case context before changing the assessment. A high score expresses confidence in the assessment regardless of impact.",
    ],
    expiry: [
      "Indikatorns giltighet",
      "Indicator expiry",
      "Ange när bedömningen behöver granskas på nytt.",
      "Set the point at which the assessment needs review.",
      "Kontrollera aktuell källa innan du förlänger giltigheten. Tidigare observationer finns kvar i historiken.",
      "Check the latest source before extending validity. Earlier observations remain in history.",
    ],
    graph: [
      "Läs relationsgrafen",
      "Reading the graph",
      "Noder är objekt. En linje beskriver sambandet mellan två objekt inom ditt urval.",
      "Nodes represent objects. A line describes a relationship within your selection.",
      "Välj en nod för detaljer. Expandera stegvis eller begränsa med typ och datum. Samobservation visar gemensamt sammanhang och kräver egen analys.",
      "Select a node for details. Expand in steps or narrow by type and date. Co-observation indicates shared context and requires separate assessment.",
    ],
    hunt: [
      "Threat hunting",
      "Threat hunting",
      "Utgå från en hypotes och en godkänd datakälla för kunden.",
      "Start with a hypothesis and an approved data source for the customer.",
      "Välj ärende före observation. Avgränsa uppdraget och dokumentera vad som stöder eller motsäger hypotesen.",
      "Select a case before its observation. Define the scope and record evidence for and against the hypothesis.",
    ],
    attack: [
      "MITRE ATT&CK",
      "MITRE ATT&CK",
      "Koppla en observerad teknik till dess teknik-ID när underlaget stöder klassningen.",
      "Map an observed technique to its technique ID when supported by evidence.",
      "Kontrollera beskrivningen och välj rätt detaljnivå, exempelvis T1071.004. Håll isär observation och antagande.",
      "Check the description and level of detail, for example T1071.004. Keep observations separate from assumptions.",
    ],
    detection: [
      "Detektionsregler",
      "Detection engineering",
      "Knyt regeln till relevant teknik och datakälla. Ange ansvarig för granskning.",
      "Link the rule to the relevant technique and data source. Assign a reviewer.",
      "Dokumentera förväntat utfall och testresultat före godkännande. Kontrollera driftsättning separat i målmiljön.",
      "Document expected and observed results before approval. Verify deployment separately in the target environment.",
    ],
    skill: [
      "Kompetensnivå",
      "Skill level",
      "Nivån beskriver hur självständigt personen kan arbeta inom området.",
      "The level describes how independently the person can work in this area.",
      "Använd nivådefinitionen och kontrollera när kompetensen verifierades. Jämför med passets krav innan du planerar bemanning.",
      "Use the level definition and check when the skill was verified. Compare it with shift requirements before scheduling.",
    ],
    capacity: [
      "Kapacitetsprognos",
      "Capacity forecast",
      "Jämför planerad bemanning med tillgänglig tid och arbetsbelastning för perioden.",
      "Compare planned staffing with availability and workload for the period.",
      "Granska frånvaro, överlapp och inrapporterad tid. Kontrollera kompetenstäckning innan du flyttar resurser.",
      "Review absences, overlaps and logged time. Check skill coverage before reallocating staff.",
    ],
    rota: [
      "Jour och schemaundantag",
      "On-call and overrides",
      "Kontrollera vecka, tidszon och roll. Ett undantag gäller under den angivna perioden.",
      "Check week, time zone and role. An override applies for the stated period.",
      "Välj ordinarie pass innan du anger ersättare. Vid helgdag, kontrollera start och slut, godkännare och faktisk täckning i veckovyn.",
      "Select the regular shift before assigning a substitute. For holidays, check start, end, approver and coverage in the week view.",
    ],
    flash: [
      "Banner och flash",
      "Banner and flash",
      "En banner lyfter viktig information. Ett flash-meddelande kan kräva kvittens.",
      "A banner highlights important information. A flash message can require acknowledgement.",
      "Kontrollera målgrupp och visningstid i förhandsgranskningen före publicering. Alla kunder omfattar även nytillkomna kunder under perioden.",
      "Check the audience and display period in preview before publishing. All customers includes those added during the period.",
    ],
    notify: [
      "Kundnotifiering",
      "Customer notification",
      "E-postvalet köar en portallänk till godkända kontakter vid publicering.",
      "The email option queues a portal link for approved contacts on publication.",
      "Kontrollera mottagarantal och språk före bekräftelse. Skilj på köat meddelande, läsning och kvittens.",
      "Check recipient count and language before confirming. Distinguish queued messages from reads and acknowledgements.",
    ],
    integration: [
      "Integrationer",
      "Integrations",
      "Integrationsavtalet styr vilken information en anslutning får hantera.",
      "The integration policy governs what data a connection may handle.",
      "Kontrollera kund, riktning och godkänd mottagare. Använd avsedd hantering av hemligheter och håll nycklar utanför fritextfält.",
      "Verify customer, direction and approved destination. Use the designated secret store and keep keys out of text fields.",
    ],
    audit: [
      "Auditlogg och export",
      "Audit log and export",
      "Loggen visar händelser och beslut. Begränsa tidsperiod och underlag till det aktuella syftet.",
      "The log records events and decisions. Limit dates and evidence to the current purpose.",
      "Kontrollera kund och ärende. Granska varje vald rad och mottagare före utlämning. En begäran ger ingen ny direktåtkomst.",
      "Check the customer and case. Review each selected row and recipient before release. A request grants no new direct access.",
    ],
    ack: [
      "Kvittera meddelande",
      "Acknowledge message",
      "Kvittens bekräftar att du tagit emot meddelandet.",
      "Acknowledgement records that you have received the message.",
      "Läs hela meddelandet och kontrollera eventuella åtgärder. Utför och följ upp dem separat.",
      "Read the full message and check required actions. Carry out and follow up on those separately.",
    ],
  };
  const make = (tag, text) =>
    Object.assign(document.createElement(tag), { textContent: text || "" });
  const dialog = make("dialog");
  dialog.className = "contextHelp";
  dialog.setAttribute("aria-labelledby", "topicTitle");
  document.body.append(dialog);
  function attach(target, key) {
    if (!target || !topics[key] || target.querySelector(".helpKey")) return;
    const [sv, english, body, bodyEn, more, moreEn] = topics[key],
      title = L(sv, english);
    const button = make("button");
    button.type = "button";
    button.className = "helpKey";
    button.setAttribute("aria-label", L("Hjälp om ", "Help with ") + title);
    button.setAttribute("aria-haspopup", "dialog");
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const h = make("h2", title);
      h.id = "topicTitle";
      const close = make("button", L("Stäng", "Close"));
      close.type = "button";
      close.className = "secondary";
      close.onclick = () => dialog.close();
      const details = make("details");
      details.append(
        make("summary", L("Läs mer", "Learn more")),
        make("p", L(more, moreEn)),
      );
      dialog.replaceChildren(h, make("p", L(body, bodyEn)), details, close);
      dialog.showModal();
    };
    if (target.tagName === "LABEL") {
      const text = target.firstChild;
      if (!text || text.nodeType !== 3 || !text.textContent.trim()) return;
      const line = make("span");
      line.className = "helpLine";
      text.replaceWith(line);
      line.append(text, button);
    } else if (target.id === "indicatorText") target.after(button);
    else target.append(button);
  }
  const first = (selector) => main.querySelector(selector);
  const pages = {
    graph: "graph",
    intelligence: "hunt",
    intel: "ioc",
    ioc: "ioc",
    indicator: "ioc",
    operations: "major",
    detection: "detection",
    capacity: "capacity",
    rota: "rota",
    communications: "flash",
    integrations: "integration",
    audit: "audit",
    admin: "roles",
    groups: "groups",
    access: "roles",
    metrics: "sla",
    message: "ack",
  };
  const registry = {
    major: "major",
    hunt: "hunt",
    mandate: "mandate",
    escalation: "pause",
    skill: "skill",
    shift: "rota",
    sla: "sla",
    adapter: "integration",
    detection: "detection",
    rule: "detection",
    assessment: "ioc",
  };
  attach(first("h1"), page === "registry" ? registry[model] : pages[page]);
  const fields = {
    severity: "severity",
    priority: "priority",
    tlp: "tlp",
    acl: "tlp",
    technique: "attack",
    confidence: "ioc",
    expiry: "expiry",
    attendees: "people",
    copy: "people",
    member: "groups",
    scopeList: "scope",
    commander: "major",
    decision: "mandate",
    shift: "rota",
    level: "skill",
    hypothesis: "hunt",
  };
  for (const [name, key] of Object.entries(fields)) {
    const input = first(
      'form [name="' +
        name +
        '"]:not([type=hidden]),form [data-pick][name="' +
        name +
        '"]',
    );
    attach(input?.closest("label"), key);
  }
  attach(first("#sla h2"), "sla");
  attach(first("#indicators h2"), "ioc");
  attach(first("#audience legend"), "notify");
  attach(first(".role-picker[data-required-message] legend"), "roles");
  attach(first("#permissions h3"), "groups");
  attach(first("#tags h2"), "people");
  if (staff === "true" && page === "detail")
    attach(first("#dialog h2"), "comment");
  attach(
    first("#sla [name=reason]")
      ?.closest("form")
      ?.parentElement.querySelector("b"),
    "pause",
  );
  if (page === "work")
    attach(
      first('a[href*="/registry/mandate"]')
        ?.closest("section")
        ?.querySelector("h2"),
      "mandate",
    );
})();
