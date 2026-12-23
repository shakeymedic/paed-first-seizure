// Checks the doses, GCS total and red flags the tool works out, on the website (index.html) and
// the SharePoint copy (paed-seizure-standalone.html).
// Doses are the ones on the tool's labels. Checked against BNFc on 23 Dec 2026: lorazepam
// 100 micrograms/kg (max 4 mg), levetiracetam 40 mg/kg (max 3 g) and ceftriaxone 80 mg/kg
// (max 4 g) match. Phenytoin 20 mg/kg with no maximum and buccal midazolam by age band
// (2.5 / 5 / 7.5 / 10 mg; 300 micrograms/kg under 3 months) also follow BNFc.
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
    test(`${file}: loads with no script errors and no doses until a weight is entered`, async () => {
        const p = await openPage(file);
        assert.deepEqual(p.errors, []);
        assert.equal(await dose(p, 'lorazepam'), '');
    });

    test(`${file}: 15 kg child`, async () => {
        const p = await weighed(file, 15);
        assert.equal(await dose(p, 'lorazepam'), '≈ 1.5 mg');        // 0.1 mg/kg
        assert.equal(await dose(p, 'levetiracetam'), '≈ 600 mg');    // 40 mg/kg
        assert.equal(await dose(p, 'phenytoin'), '≈ 300 mg');        // 20 mg/kg
        assert.equal(await dose(p, 'ceftriaxone'), '≈ 1200 mg');     // 80 mg/kg
        assert.equal(await dose(p, 'dextrose'), '≈ 30 ml (10% dextrose)'); // 2 ml/kg
        assert.equal(await dose(p, 'midazolam'), '');                // by age: no DOB yet
    });

    test(`${file}: maximum doses for a 60 kg child`, async () => {
        const p = await weighed(file, 60);
        assert.equal(await dose(p, 'lorazepam'), '≈ 4 mg');
        assert.equal(await dose(p, 'levetiracetam'), '≈ 2400 mg');
        assert.equal(await dose(p, 'ceftriaxone'), '≈ 4000 mg');
        const big = await weighed(file, 90);
        assert.equal(await dose(big, 'levetiracetam'), '≈ 3000 mg');
    });

    test(`${file}: phenytoin 20 mg/kg with no 1 g cap (BNFc)`, async () => {
        assert.equal(await dose(await weighed(file, 60), 'phenytoin'), '≈ 1200 mg');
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
        // under 3 months it is 300 micrograms/kg, so it needs the weight; max 2.5 mg from 1 month
        assert.equal(await at({ months: 2 }), '');
        await set(p, '#p_weight', 5);
        assert.equal(await dose(p, 'midazolam'), '≈ 1.5 mg');
        await set(p, '#p_weight', 10);
        assert.equal(await dose(p, 'midazolam'), '≈ 2.5 mg');
        await set(p, '#p_dob', new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10));
        await set(p, '#p_weight', 3.5);
        assert.equal(await dose(p, 'midazolam'), '≈ 1.1 mg');      // neonate, no cap: 1.05 mg
    });

    test(`${file}: clearing the weight clears the doses`, async () => {
        const p = await weighed(file, 20);
        await set(p, '#p_weight', '');
        assert.equal(await dose(p, 'phenytoin'), '');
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
