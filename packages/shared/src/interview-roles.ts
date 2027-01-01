export interface InterviewRoleFamily {
  name: string;
  roles: readonly string[];
}

export const INTERVIEW_ROLE_FAMILIES: readonly InterviewRoleFamily[] = [
  {
    name: "Software and engineering",
    roles: [
      "Software engineer",
      "Frontend engineer",
      "Backend engineer",
      "Full-stack engineer",
      "Mobile engineer",
      "DevOps / SRE",
      "Security engineer",
      "QA / test engineer",
      "Embedded engineer",
      "Solutions architect",
      "Engineering manager",
    ],
  },
  {
    name: "Data and AI",
    roles: [
      "Data analyst",
      "Data engineer",
      "Data scientist",
      "Machine learning engineer",
      "Analytics engineer",
      "Business intelligence analyst",
    ],
  },
  {
    name: "Product and design",
    roles: [
      "Product manager",
      "Product designer",
      "UX researcher",
      "Project manager",
      "Business analyst",
      "Scrum master",
    ],
  },
  {
    name: "Healthcare",
    roles: [
      "Registered nurse",
      "Healthcare assistant",
      "Doctor",
      "Pharmacist",
      "Physiotherapist",
      "Care worker",
      "Medical receptionist",
    ],
  },
  {
    name: "Education",
    roles: [
      "Teacher",
      "Teaching assistant",
      "Lecturer",
      "Tutor",
      "Early years practitioner",
      "School administrator",
    ],
  },
  {
    name: "Finance and accounting",
    roles: [
      "Accountant",
      "Auditor",
      "Financial analyst",
      "Bookkeeper",
      "Payroll specialist",
      "Investment analyst",
    ],
  },
  {
    name: "Sales and marketing",
    roles: [
      "Sales executive",
      "Account manager",
      "Business development manager",
      "Marketing manager",
      "Content marketer",
      "Retail sales assistant",
    ],
  },
  {
    name: "Operations and logistics",
    roles: [
      "Operations manager",
      "Supply chain coordinator",
      "Logistics coordinator",
      "Warehouse operative",
      "Procurement specialist",
    ],
  },
  {
    name: "Legal and compliance",
    roles: [
      "Solicitor",
      "Paralegal",
      "Legal assistant",
      "Compliance officer",
    ],
  },
  {
    name: "Human resources",
    roles: [
      "HR advisor",
      "Recruiter",
      "People partner",
      "Learning and development specialist",
    ],
  },
  {
    name: "Customer support",
    roles: [
      "Customer support advisor",
      "Customer success manager",
      "Call centre advisor",
      "Technical support specialist",
    ],
  },
  {
    name: "Hospitality and retail",
    roles: [
      "Store manager",
      "Retail assistant",
      "Chef",
      "Waiter",
      "Hotel receptionist",
      "Barista",
    ],
  },
  {
    name: "Construction and trades",
    roles: [
      "Electrician",
      "Plumber",
      "Carpenter",
      "Site manager",
      "Quantity surveyor",
      "Civil engineer",
    ],
  },
  {
    name: "Public sector",
    roles: [
      "Civil servant",
      "Police officer",
      "Social worker",
      "Local government officer",
    ],
  },
  {
    name: "Science and research",
    roles: [
      "Research scientist",
      "Laboratory technician",
      "Clinical researcher",
    ],
  },
  {
    name: "Creative and media",
    roles: [
      "Graphic designer",
      "Journalist",
      "Copywriter",
      "Video editor",
      "Photographer",
    ],
  },
  {
    name: "Other",
    roles: [],
  },
];

export const INTERVIEW_ROLE_FAMILY_NAMES = INTERVIEW_ROLE_FAMILIES.map(
  (family) => family.name,
);

export const INTERVIEW_ROLE_OPTIONS = INTERVIEW_ROLE_FAMILIES.flatMap(
  (family) => family.roles,
);

const FAMILY_EMPHASIS: Record<string, string> = {
  "Software and engineering":
    "Emphasise systems, code quality, debugging, delivery, and collaboration with product and design.",
  "Data and AI":
    "Emphasise data quality, analysis, models, measurement, and how insights changed a decision.",
  Healthcare:
    "Emphasise patient safety, clinical judgement, communication, and working in a care team.",
  Education:
    "Emphasise learners, lesson planning, inclusion, assessment, and progress.",
  "Finance and accounting":
    "Emphasise accuracy, controls, reporting, stakeholders, and commercial judgement.",
  "Sales and marketing":
    "Emphasise customers, pipeline, campaigns, conversion, and measurable results.",
  "Operations and logistics":
    "Emphasise process, reliability, safety, throughput, and coordination.",
  "Legal and compliance":
    "Emphasise judgement, risk, accuracy, confidentiality, and clear advice.",
  "Human resources":
    "Emphasise people, fairness, hiring, employee relations, and organisational outcomes.",
  "Customer support":
    "Emphasise listening, resolution, empathy, product knowledge, and follow-through.",
  "Hospitality and retail":
    "Emphasise guests or customers, service standards, pace, and teamwork on shift.",
  "Construction and trades":
    "Emphasise safety, quality of work, site coordination, and finishing to specification.",
  "Public sector":
    "Emphasise public service, procedure, fairness, stakeholders, and accountable decisions.",
  "Science and research":
    "Emphasise method, evidence, lab or field practice, and careful reporting.",
  "Creative and media":
    "Emphasise craft, audience, briefs, iteration, and finished work.",
  "Product and design":
    "Emphasise users, problems, trade-offs, collaboration, and outcomes.",
};

export function findInterviewRoleFamily(role: string): string {
  const title = role.trim();
  if (!title) {
    return "";
  }
  const match = INTERVIEW_ROLE_FAMILIES.find((family) =>
    family.roles.includes(title),
  );
  return match?.name ?? "";
}

export function rolesForFamily(
  familyName: string,
  customRoles: readonly string[] = [],
): string[] {
  const family = INTERVIEW_ROLE_FAMILIES.find(
    (entry) => entry.name === familyName,
  );
  const listed = family ? [...family.roles] : [];
  for (const custom of customRoles) {
    const title = custom.trim();
    if (title && !listed.includes(title)) {
      listed.push(title);
    }
  }
  return listed;
}

export function interviewRoleGuidance(family: string, role: string): string {
  const title = role.trim();
  const field =
    family.trim() || findInterviewRoleFamily(title) || "the stated field";
  if (!title) {
    return "The target role was not specified. Do not assume a software interview.";
  }
  const emphasis =
    FAMILY_EMPHASIS[field] ??
    `Use the language, duties, and success measures of ${field}.`;
  return [
    `The candidate is interviewing for ${title} in ${field}.`,
    emphasis,
    "Adapt examples, vocabulary, and priorities to that role.",
    "Do not answer as if every interview were a software interview.",
  ].join(" ");
}
