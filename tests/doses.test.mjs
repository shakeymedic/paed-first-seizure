// Checks the doses, GCS total and red flags the tool works out, on the website (index.html) and
// the SharePoint copy (paed-seizure-standalone.html).
// Doses are the ones on the tool's labels. Checked against BNFc on 23 Dec 2026: lorazepam
// 100 micrograms/kg (max 4 mg) and ceftriaxone 80 mg/kg (max 4 g) match; buccal midazolam by
// age band (2.5 / 5 / 7.5 / 10 mg) follows BNFc. Phenytoin (20 mg/kg over 20 min, max 1.5 g
// with ECG monitoring) and levetiracetam (40 to 60 mg/kg over 5 min, max 4.5 g) follow the
// RCUK paediatric emergency algorithms, February 2026 (Jake, 1 Jan 2027: match RCUK).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openPage, closeBrowser, set, text } from './helpers.mjs';

after(closeBrowser);

function dob({ years = 0, months = 0 }) {
    const d = new Date(Date.now() - ((years * 12 + months) * 30.44 + 5) * 86400000);
    return d.toISOString().slice(0, 10);
}

async function weighed(file, kg) {
    const p = await openPage(file);
    await set(p, '#p_weight', kg);
    return p;
}
const dose = (p, drug) => text(p, '#dose_' + drug);

for (const file of ['index.html', 'paed-seizure-standalone.html']) {
    test(`${file}: loads with no script errors`, async () => {
        const p = await openPage(file);
        assert.deepEqual(p.errors, []);
    });

    test(`${file}: no dose is worked out from the weight; per-kg doses are in the labels`, async () => {
        const p = await weighed(file, 15);
        for (const drug of ['lorazepam', 'phenytoin', 'levetiracetam', 'dextrose', 'ceftriaxone']) assert.equal(await p.locator('#dose_' + drug).count(), 0, drug);
        const body = await p.textContent('body');
        for (const s of ['0.1mg/kg, max 4mg', '20mg/kg over 20 min, max 1.5g with ECG monitoring', '40–60mg/kg over 5 min, max 4.5g', 'Dextrose 10% 2ml/kg', 'Ceftriaxone 80mg/kg (max 4g)']) assert.ok(body.includes(s), s);
        assert.ok(!/≈/.test(body), 'no worked-out dose');
    });

    test(`${file}: buccal midazolam by BNFc age band`, async () => {
        const p = await openPage(file);
        const at = async (age) => { await set(p, '#p_dob', dob(age)); return dose(p, 'midazolam'); };
        assert.equal(await at({ months: 4 }), '2.5 mg');
        assert.equal(await at({ months: 11 }), '2.5 mg');
        assert.equal(await at({ years: 1 }), '5 mg');
        assert.equal(await at({ years: 4, months: 11 }), '5 mg');
        assert.equal(await at({ years: 5 }), '7.5 mg');
        assert.equal(await at({ years: 9, months: 11 }), '7.5 mg');
        assert.equal(await at({ years: 10 }), '10 mg');
        assert.equal(await at({ years: 16 }), '10 mg');
        // under 3 months it is 300 micrograms/kg: shown in the label only, never worked out from the weight
        assert.equal(await at({ months: 2 }), '');
    });

    test(`${file}: GCS total`, async () => {
        const p = await openPage(file);
        await set(p, '#gcs_e', 3);
        await set(p, '#gcs_v', 4);
        assert.equal(await p.inputValue('#gcs_total'), '');
        await set(p, '#gcs_m', 6);
        assert.equal(await p.inputValue('#gcs_total'), '13');
    });

    test(`${file}: red flags for age under 6 months, low glucose and a seizure over 30 minutes`, async () => {
        const p = await openPage(file);
        const flags = () => text(p, '#redflags_display');
        assert.match(await flags(), /No red flags/);
        await set(p, '#p_dob', dob({ months: 4 }));
        assert.match(await flags(), /Age <6 months/);
        await set(p, '#x_glucose', '3.2');
        assert.match(await flags(), /Abnormal glucose \(3\.2 mmol\/L\)/);
        await set(p, '#e_duration', 31);
        assert.match(await flags(), /status epilepticus/);
    });

    test(`${file}: febrile status under 12 months warns against sodium-channel blockers`, async () => {
        const p = await openPage(file);
        await set(p, '#p_dob', dob({ months: 9 }));
        await set(p, 'input[name="c_febrile"][value="Yes"]', true);
        await set(p, '#e_duration', 40);
        assert.match(await text(p, '#redflags_display'), /Dravet/);
    });
}
