import { describe, expect, it } from "vitest";
import { interpretNppes } from "../nppes";
import { indexLeie, parseLeieCsv, screenLeie } from "../leie";
import { checksToRows, evaluateRegistry, resetLeieCache } from "../registry-checks";

const NPPES_HIT = {
  result_count: 1,
  results: [
    {
      basic: { first_name: "DAVID", last_name: "WIEBE", middle_name: "A" },
      taxonomies: [
        { code: "207W00000X", desc: "Ophthalmology", primary: true, state: "NE" },
      ],
      addresses: [
        { address_purpose: "MAILING", state: "NE" },
        { address_purpose: "LOCATION", state: "NE" },
      ],
    },
  ],
};

const LEIE = `LASTNAME,FIRSTNAME,MIDNAME,BUSNAME,GENERAL,SPECIALTY,UPIN,NPI,DOB,ADDRESS,CITY,STATE,ZIP,EXCLTYPE,EXCLDATE,REINDATE,WAIVERDATE,WVRSTATE
ACKERMANN,ANNE,E,,CHIROPRACTIC PRACT,CHIROPRACTIC,,1750580676,19541102,3148 ROCKMONT LANE,MARIETTA,GA,30066,1128b14,19970218,0,0,
,,,"#1 MARKETING SERVICE, INC",OTHER BUSINESS,SOBER HOME,,0,,239 BRIGHTON BEACH AVENUE,BROOKLYN,NY,11235,1128a1,20200319,0,0,
SMITH,JOHN,,,NURSE,NURSE,,0,,1 MAIN,AUSTIN,TX,78701,1128a1,20200101,0,0,
`;

describe("interpretNppes", () => {
  it("matches name, taxonomy and state", () => {
    const v = interpretNppes(NPPES_HIT, { fullName: "David Wiebe", state: "NE" });
    expect(v.status).toBe("match");
    expect(v.detail.taxonomy).toBe("Ophthalmology");
    expect(v.detail.state).toBe("NE");
    expect(v.detail.nameOk).toBe(true);
    expect(v.detail.stateOk).toBe(true);
  });

  it("flags a name or state that disagrees", () => {
    const name = interpretNppes(NPPES_HIT, { fullName: "Jane Roe", state: "NE" });
    expect(name.status).toBe("mismatch");
    expect(name.detail.nameOk).toBe(false);
    const state = interpretNppes(NPPES_HIT, { fullName: "David A Wiebe", state: "TX" });
    expect(state.status).toBe("mismatch");
    expect(state.detail.stateOk).toBe(false);
  });

  it("reports a missing registry record", () => {
    expect(interpretNppes({ result_count: 0, results: [] }).status).toBe("not_found");
  });
});

describe("LEIE", () => {
  const index = indexLeie(parseLeieCsv(LEIE));

  it("keeps quoted commas inside one field", () => {
    const rows = parseLeieCsv(LEIE);
    expect(rows.some((r) => r.last === "" && !r.npi)).toBe(true);
  });

  it("excludes a clinician whose NPI is on the list", () => {
    const v = screenLeie(index, { npi: "1750580676", fullName: "Someone Else" });
    expect(v.status).toBe("excluded");
    expect(v.detail.matchedOn).toBe("npi");
    expect(v.detail.exclType).toBe("1128b14");
  });

  it("does not treat a business row with NPI 0 as an NPI hit", () => {
    expect(screenLeie(index, { npi: "0", fullName: "No Such Person" }).status).toBe(
      "review",
    );
  });

  it("asks staff to review a name match that is not the same NPI", () => {
    const v = screenLeie(index, { npi: "1679576722", fullName: "John Smith" });
    expect(v.status).toBe("review");
    expect(v.detail.matchedOn).toBe("name");
  });

  it("is clear when the NPI is absent from the list", () => {
    const v = screenLeie(index, { npi: "1679576722", fullName: "David Wiebe" });
    expect(v.status).toBe("clear");
  });
});

describe("evaluateRegistry", () => {
  it("does not call NPPES for a bad checksum and still screens the supplied list", async () => {
    resetLeieCache();
    let called = false;
    const result = await evaluateRegistry(
      { npi: "1234567890", fullName: "Anne Ackermann" },
      {
        leieCsv: LEIE,
        fetchImpl: async () => {
          called = true;
          throw new Error("should not fetch");
        },
      },
    );
    expect(called).toBe(false);
    expect(result.nppes.status).toBe("not_found");
    expect(result.oig.status).toBe("review");
    const rows = checksToRows("prov", "staff", "2026-12-07T00:00:00.000Z", "1234567890", result);
    expect(rows).toHaveLength(2);
    expect(rows[0].checked_at).toBe("2026-12-07T00:00:00.000Z");
    expect(rows[1].kind).toBe("oig_leie");
  });
});
