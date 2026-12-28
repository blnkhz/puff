#!/usr/bin/env node
// coffee, made with puff
//
//   node coffee.mjs      plays until you press Ctrl+C
//   node coffee.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './coffee.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = 36
export const rows = 20
const delay = 66.67
const load = () => (data ??= JSON.parse(inflateRawSync(Buffer.from(packed, 'base64'))))
let data

const to256 = function to256(r, g, b) {
	const steps = [
		0,
		95,
		135,
		175,
		215,
		255
	];
	const near = (v) => steps.reduce((best, s, i) => Math.abs(s - v) < Math.abs(steps[best] - v) ? i : best, 0);
	const [x, y, z] = [
		near(r),
		near(g),
		near(b)
	];
	const gray = Math.max(0, Math.min(23, Math.round(((r + g + b) / 3 - 8) / 10)));
	const off = (p, q, s) => (p - r) ** 2 + (q - g) ** 2 + (s - b) ** 2;
	const level = 8 + gray * 10;
	return off(level, level, level) < off(steps[x], steps[y], steps[z]) ? 232 + gray : 16 + 36 * x + 6 * y + z;
}

/** Keeps to the colors the terminal has. NO_COLOR and FORCE_COLOR work too. */
function tint(text, out) {
  const { COLORTERM = '', NO_COLOR, FORCE_COLOR } = process.env
  // Node takes some terminals for 256 colors even when they say they have them all.
  const all = /truecolor|24bit/i.test(COLORTERM) && !NO_COLOR && !FORCE_COLOR
  const depth = !out.isTTY ? 1 : all ? 24 : out.getColorDepth()
  if (depth >= 24) return text
  return text
    .replace(/\x1b\[([34])8;2;(\d+);(\d+);(\d+)m/g, (_, layer, r, g, b) =>
      depth < 8 ? '' : `\x1b[${layer}8;5;${to256(+r, +g, +b)}m`)
    .replace(/\x1b\[[34]8;5;\d+m/g, (code) => (depth < 8 ? '' : code))
}

/** One frame as text, ready to print. */
export const still = (out = process.stdout) => tint(load().still, out).replace(/\n$/, '')

/** Plays it, then leaves the cursor below. Does nothing and gives false if it doesn't fit. */
export async function play({ times = 1, out = process.stdout, signal } = {}) {
  if (!out.isTTY || (out.columns && (out.columns < cols || out.rows <= rows))) return false
  const steps = load().steps.map((step) => tint(step, out))
  const finish = () => out.write('\x1b[0m\r\x1b[19B\n\x1b[?7h\x1b[?25h')
  const quit = () => {
    finish()
    process.exit(130)
  }
  process.once('SIGINT', quit)
  out.write('\x1b[?25l\x1b[?7l' + '\n'.repeat(rows - 1) + '\r\x1b[19A' + steps[0])
  const start = performance.now()
  const count = steps.length - 1
  for (let n = 1; n < count * times && !signal?.aborted; n++) {
    await new Promise((resolve) => setTimeout(resolve, start + n * delay - performance.now()))
    out.write(steps[n % count || count])
  }
  process.off('SIGINT', quit)
  finish()
  return true
}

const packed =
  'zZ3LjvS2EYVfpTGCNtOGIFHdus0iHfMx7GwCBEgAOwhiZxXk3QNKarEofUVSPTNBZuPfapGiyKpTt0Pq32+//f63X355m94uz7+f/1XXzZ9/aocP82Ha4aOpzUfT/1pV6w/1rz//Xbu1GedblS6KspzmdtX1MUF32qOnspxcw2ly/8oYxjrix2OaKnfD5P51aKc1K9dhnny7hxtl7kOm+W95pwma6Q2ravl9mnYrIhs0/Udzbz9Mffu1Cv/kXcN9vqsZdi81X2w799/wh27w3UYfJwem3DiVD/wry9z2xw7K+W+WkswuSmhfFpOb3CkUtUgfopelfVEU12Vhi/f8TpZ+th6K9+t1mqrllc50snVQFO9zH9M8tBN9FMXW3vUwv0v+MIqguWu/TsZe0JUeSqVtXuupXNvJhqBjWvPtbxZkRT1jjUU7KYRvP7z99vtf/vHb2/TT23r5D6Y23V/X/2l+/Pmf6z97G0G0VfsfZXVsONgVKS8XqQNB19Vjet7ymOiWzs54Oy29+Lff3XK9rr0U1ysOZaqeY9260KBUtDNWmVvArw2n+nqHR7VRkC3e34J50J8bblZ/xxdq7KQB3XSmxQZtvLCNPQDqEw2nWR5LEhjXqty3WdFrXrmioMWdm22w90SMBWsW2VPHuMeo9xWiLlX1EFYaWh1QxYGSe7zSKLyfcWjfQtwq8YPEdNrfpN57swGkrOBAWlUFPUkzuI1y/KMEj1/efkiBSdOoaLJhwgNesLEwxNGWh3/JZw0WF37Y+hrtdKXJHy1pwhiCgVNPUndwS/pkS/muNw10nhNjxM09TUx7txd4rd6WqxXGp8LVprMFLiJcvW0X2wCbn3e2Vpqu10XI1JoIwUwMTl0PQmKCd4Gp6q3XCT/DRpWFJyIfoLpPycIZoyEnodOEBN7R3Eg9xMVxW/uRxKn3d7YoD+N2tbdVRQA14Nzbi0NE0jSSRePH5uFAitJwVpQGTZKKB+MJgQX4R4s/cfQznqGZd0FEP7VNYg6ESOHT1ZBIEzPoUQpOUsjuCD9+sW/0u6ntatarC/3c2+oyRxoTqKYZ0UD0zuN4PlYKxS0hFDzTYJjCNaerBq/2zoE6Xu/8zS3KVWP9GgMCNQMDiYiS5ZLUBHNpFJFd4DDvhCJhELCthH1Xl9zYd1xqKQSBYJabL0Xy93SaEO+9mzvYV5waobH5IuNe5ZhuCiwKCEnTbVdbDRTAxowpUMgJcUgEvGKPJE/epJiaDEXnhaGfhQElYXHd0YjMoYgiENu7w4N7ungnmVOU8faSpMA4FFvBcKKI1xzV5OLPaLPyh1k+unyw1Kk+ZaXEzW2jCRz56m1tXeqLsOtmfVoLX9sDZQWy7CT0mZCihSJ/RaAUGrbWbume432yo/u3idMKQAXHvIp7l5CNgwPzKOdM9ulm6FU11vVVucD9CHU70dJTKeTgSFXPBzmx9B0a9Fq6ww7FCKvu9rpkOumVEY5actKH7c7BkjVj/8qge5xt15Ixerh89Ia1xRc31kEId0N60iEYD3mBOBhG0TfGRKazxZxtJ2/kviz2NBWER42RYnHVc2MiFtoZN7RGhZ8LsHvOjEq4CYb7JTFSxAzheDnNe7yIS2saNmETZiZ7DsKD6AhWqj0ROncEBobFX2RF2NtuyeEQkbGhKUE5HW0hXF+5vt2XuyRqkEyyzSFQbSF1JdyVSFgDSfAw/aWtJWZVexmNYLoIbJBIjfWkg4bQfEDnEsPlpvtUGAKBq+ra6Q4DJVy8t3ALFjP/eZqK8momrbTRvCmRw18gGmzlGj6gL9nQat3RB2w3YZCL1Z+G1VZdisulqq4PWpAG9Uj4IzWqFF7lCK41nA5NLIyL/Z3ZxMntKS9gfPQVClfBMb3PLp+Z9oiOhBgWrrBP/bLDSlfvKbW4yZdJzGcQ7G9P67Yp498Dv1CZR1FI6WhdRktWJXeedWcBZkFEQZzmHXIyVaSNbZY23n7MGXcyzLnnxLYVvFKPDloektzikhfOueg+NxvaeBwIpykd9r3wtKQJO/W6SkokdBsuL099COLgD0TyJ0f1TZvTELMT8iVeJ+XpZ2Pjq/kr3cJtvZE1r5Wrr0UATQbqQv6nbSwTVrZ7RzsHipxlefgBwsuYzi40KKpX5GFXlk/3FAQsBjfk3RishgowSHjquzBcpv3qpA8ReCFg6VzgPDMsXp610MpH+ZBcfHolVRadZT2LSqku1Q9DZ5roAmjzW5/dlkC7DdLHMukcZi7qcN097T+E2aETaJRMagW1mKqi0SkltwwGSE76QSlrHq/6opDBLMrg8ce7jL0l7pTLU8LVAWusw1yO4/IIJcy8Z4pxr280fMIT+ox2Fp5Eyuk3pB051uKaAb8IJmvYLoeyrer+GSp0kNI8IVmzDXK8Yv4Nrs5l1T0HOKSZPKm5pFJYpOHIkJyz04nLeHEE1HvknHVtnwxVarL+9vAzsqttJIGeOBsZOZGHfwbWr4QLcp0mR3u9vtMQa/sQaEEv2RoqQjdMGMMcplI+zbYVNdrLWMx2gQY+zYZlsIZJcx1dTdJyRnJX1VI7OaAe4+f0FtxxQ5fY231MQTLPz7R2IY8eZ+2eyG6id+mgwlVCvQzSAnb2QEzffsvPfiaXJ6BeLftVKs4DYi7FX3yB6QVvzc5f2rUIq+KKJNHNBkOZmxewOu5kON6bo+1M0xW5eq7KKdQfa169rRbuBkjYTdQ4wdHs7cxsBhk5H6+foY42mApt0CMzHJ4yjxGnO00oTTr/L+xCCJw7rfuZrn8c8V0KyHVl6JM3YRa/IULFN7VwU+n3xq4M+/LBHqiokzLAWUG+p0J6+5KFIvE4IWFcCcYaKLpkI3ECvpOmrqZZckijG94gxarFkEMpmW638mKzfe99X1iQ7OhZXYA+IY6L3RHksebReYx8L0V2vHPJb8ZXffCCwQ1jFrHr1aB6zIuHM1IZUOYNAxJFpuJc89DvmdA03YKU3kGxklVCYxbXibygGmUaKfTMrf2aUqPM5CgSxqDLXIxlWxXZOy9nmofUZEj7NbYIbpHSkqhCF8jZkLS87Qlw2xm+q1+DeDp59oWVafWxsw8rghBx85qQd3KzV4lhoVJ8SajdqA4341JCSPREdj406Yb4wbtIB1H1LdDH6K3bZhonryHS5sJkXx+yO2n+RBZ+JgvOoa9OVxNVcRGvDshuZErUYC/VRGkXhnxnQch3UOOhaNoxGP7mSWmJ6ThEforHq0Jh3KyPmF1KEhGOWdATqJ3UdGZO7xZo6J8Y/epW6WSrM6IEIQ9MvNzp4jPXF7crmSRGEtB9zMF5ZuRwyF1UyguUygtAvm6gSuRrzLPjUKESE0J3GwhoxQArRHuH3qbZi1kQcMSPG0Hw3R8mooskYG6wStqjAS7qJ1EN8Y75lJ566M6yiFeDkCvaonSBUri3H3ryZBrV7eHdVyBTp3mpOtAslZfKV15y3IHoZpoLMn+rcgnt3F7EEwipK0NZXoNfjlKdgf8Y692iKhD+cnQylqfWt+WHZsw8fyeKyWoJK775HY2vbt7Z616OKyB3I5HzdBsz5g3y0RhnOSQCF349r2F3xshTufoat/CndMsopPovqpnqJIhoMSOknZ5QjyjxlapoPkpC2XenPEzKzrTO6mqRrxXuXQ5aodqLmFYktmKqxT7edFduMwDNoi7UhRK1Tx41sUZHu8r1lSeahz77WA9lELw3qsWSacfOy0WkdAZbfU0WziTpe6HOcylxSpqMvBJENWfNKWOEldZeF/jPWQFdEZLJvXvz0v7jbcWd17S/p6/V9J/KkYzzoQYCOd7z7lo5ByRXg2evKqYG/AyiUYhdXUGJrPrOA3peoXguZ35hE/RhL/750d+DdHko6xoivyDTOVsKM7Bdzc0Eh6AkFDbMN0zgWzyR9jDUVUu0VwiP0Qvhfj0/izhjglkYZjW3t+vcAR4s1sbqL3BQET0i0U0lKA3qjMjofE/uBtYatyP2TxbEJcNmqPGRFGUW8tqcTTeuEq3V+dSK8SlgrEgaVulEWJwU78XM3kuxTY8LE9Ue8EQANU9E57ekc6qS/WyJ+CAqcN91qJrKW4M3cmdl0dVycifBLacvYvp7RP2qWUCdGCY96SQdMseB2GSWOWlI9jFMqhLsxRarUoOsLdMgMXQxvUUnmI+7E9QTUWgjdPmU/6tL03Okd32VXUqjGT+Gu2Jp9yBEJvjVKgDmDoTDlFEbaIb5UBBeqkk5rIo02x/mcJOqVMlDNj+3SqrrFedf6pwzkY56gmgXvGdiGnlvNLrVekJ7ivjJJcg870ypMTdyHlfVfWmEd6f2pamlTIzptJUu5bmcAQUoTOpoWrlez9LKDCRWdzaw7Yu4slQ2UAWQSBkeQMPti6zzX2OFk6WxFgfYBgPMQs3cE4DlT2p4Eq9vgOMWib3VNWJuF439vE/YcNnDKNQwSAO0bG/Rnp4uZKRRpKlz0hfzUfBi7Hye3wOGnNqG+4Ioy920OYGr7lp/13jDKe7SSpaBdS/rWIKekcz7ntjW+8JihlaMN75xKidj9/MZz0/NWQaogQxijEHE1fObRcO9Lnj2kjKvoi4CRyKf3P+XfVZU2xIb2OD+DHGQynnFy/JCn2sUiRVORYRJMNE8eoXkWopY9uCEsihpQuqTDmEVwWeW43WOGyra/zCLmyx47IjyGYmqCP5EuRyajKip2y/Jap3yd7KqXjTN6e2ZPiXJ2yDcwch8wg7frQyOnbGETgUV69dLz20GflJlpbePOQ912eWh9GNxv7cckCxxZWVKFaK6JlSHH3RXvFHxas3sTyhKLfIizGix2pXkEEGxC3QeQ6H2+5BQD8tb3k2IFalq4x8lvc/I2c3fWof9XM0q8omKM2Bx18M8rRc8UXUuul4cCQ4WbhBfIAjYmBc/DGJpOoKdXo86lfbnMWOaBPy0+cMJnnf6zXTMQLqfX2kSO+tyzHrS9eMAQtWRve8Bq7V9DOo4f/r2xXx9e5nnEzXafOYjf8Wgmf3SZFYsK+BmzpDYJknGR6fx4GiVAcmt5EH+e5q+RsKTZx4R31N3gNUIWTtFlE8MX+miExE3eDexGsn8/7A2c2CfKMNe/jiG7fiMHeXTRZ656RwDR80sC6W4e7ngF2igDrTjZIKzojC1QbX8RlTehKXQDb7ukzXbO/OZI/NxV5VyKPdl4Thzchy25Kv5qu+h26flVnd+4pm3JPnGNBaFoK0xqK/nr8OxAWTHZaRDo8NKIjgoaTdbOUyKjeedPZLwY5Of8sHjX5Flddl/OPJTm5xOUfhVJXtfNx+U5TsNSw2iz3wt8tTeqMAqadLw/PIi/B6PFkCGGrt9WJHK4XdJCt99bY5PzkA+RbpeEJI4L8f50E2rF7EvkW5VWEgHRWlak0NtV5+mPSV+TizJitmLi+JgHIT4TPFQ/9RL1Kymr3opMw6fS/EVOSz7uT1Q/EU30S4vw7HbeZezkQO/hES5+i/aTpo+5gZT0o566w8KoOVUTiP0RcETrAZ9+//zU74lAUPGV/JO7f7vbVKgQ9aCBrIIbbitc/LTKcAy8nXbo7Tyjhx/52j9d2xjN8pko7T84uCuL0n1Lj6m7gDwt58HcfLWpIViBX38ZBSbQc6cGvCJA02UYyQU7mySTYVoZ+aP8gK8yb3G0e+uKWfvIPjNm+FAVgPEwA2gIhe3LQ4+eMg64eRP//kv'

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.stdout.isTTY) console.log(still())
  else if (!(await play({ times: Number(process.argv[2]) || Infinity }))) {
    console.error(`This needs a window of at least ${cols} × ${rows + 1} characters.`)
    process.exitCode = 1
  }
}
