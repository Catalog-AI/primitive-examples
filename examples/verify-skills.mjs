import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import { lstat, readFile, readdir } from "node:fs/promises";
import { hash } from "node:crypto";
import { basename, join, resolve } from "node:path";

const site = "https://primitivesystems.dev";
const index = "/.well-known/agent-skills";
const aliases = {
  "primitive-background-jobs": "/SKILL.md",
  "diagnose-job-retries": "/skills/diagnose-job-retries/SKILL.md",
};
const clients = new Map([["codex", ".agents"], ["claude-code", ".claude"]]);
const args = process.argv.slice(2);
const offline = args[0] === "--offline";
if (offline) args.shift();
const [mode, project, ...targets] = args;
// Exact bytes from the GitHub CLI 2.94.0 project installs in docs/plugins.md.
// This includes all generated metadata. Do not ignore or strip unknown fields.
const githubRef = "1c8d8c0fa3f0806a2dc78775eea4d6eb149e726a";
const implementation = "first-node-csv-worker";
// Raw source copies have no GitHub CLI metadata or release commit.
const workerSource = "bd4f510b4ea6c8800476087c578eefc97d8ede6c40f10ac0a42fcae3611b64d4";
const django = "first-django-worker";
const djangoSource = "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630";
const approval = "approved-job-receipt";
const approvalSource = "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b";
const acceptanceSource = "e72e196fd95e044e7b23ba1beeab1616c4c323d8e3abc0f790e2566898cc0b9a";
const pydantic = "first-pydantic-ai-worker";
const pydanticSource = "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc";
const previousRef = "8f6e0a1c22a05813a5874589dac04fca12fd3eb0";
const previousWorker = implementation + "@" + previousRef;
const releaseWorkerRef = "264ef394656c39d15d70ad373f37b7743a7a31be";
const releaseWorker = implementation + "@" + releaseWorkerRef;
const worker140Ref = "3ef71ca704c01729cf5f52e17029252ef7c1c2fc";
const worker140 = implementation + "@" + worker140Ref;
const worker150Ref = "b96c2c8d94c9c7cdaf73ae0279e6864da6e80b3a";
const worker150 = implementation + "@" + worker150Ref;
const worker160Ref = "6f426ade07cccdab13e992e48a5dd99c4f54a741";
const worker160 = implementation + "@" + worker160Ref;
const worker161Ref = "d92ffdf158c1d4b8489da6ce2666380d10ac131e";
const worker161 = implementation + "@" + worker161Ref;
const worker170Ref = "dc3d891089a99230e4cf12d26c458ae566381e9a";
const worker170 = implementation + "@" + worker170Ref;
const worker180Ref = "3a580cbc86d1ae1593cc221f2b6396f962a45d27";
const worker180 = implementation + "@" + worker180Ref;
const worker190Ref = "534e444b6ec5ee6e6693484d974293cac0628af3";
const worker190 = implementation + "@" + worker190Ref;
const workerRef = "68d77cadbb8e95343736f5e047e7ab6310befa3d";
const pinnedWorker = implementation + "@" + workerRef;
const taggedWorker = implementation + "@skills-v1.11.0";
const previousWorkerTag = implementation + "@skills-v1.10.0";
const legacyTag = implementation + "@skills-v1.0.1";
const forecast = "first-fastapi-worker";
const forecastSource = "5f3f04509950e8c8c534e340cab19c5f2d60650850f590da0c7ec24f71fcd014";
const previousForecastRef = "50db53f8d287480c61f5c3dd571ea19a34c8548e";
const releaseForecastRef = "fd1b56840aad172ef34a35e027b53aaaa49294f1";
const waitForecastRef = "6a5f6e8ae0cab8fb157c0d2899f8afd0b7b78ff3";
const standaloneForecastRef = "6c2f9ded1c57ded2e94e6a9c85f4452219f444d8";
const approvalForecastRef = "148c67ddc86b4c6aad49a8094ce1ce98913b7b82";
const editableForecastRef = "25fed65ceb413ca22fd320588ea12ecb456d1f66";
const forecastRef = "534e444b6ec5ee6e6693484d974293cac0628af3";
const calculationRef = "c0c98865c6935b6dadf50b9fca12bc23000b610f";
const pinnedForecast = forecast + "@" + calculationRef;
const guides112 = "9e70ede4eef3ab1567b36ca0240359aa7f45ee0a";
const guides113 = "a4062eed725394187d71ed4c7b79816a1f7a12ce";
const guides114 = "9151a0cc2e337bb39be06ed833c7dce0af6264a2";
const guides115 = "e468c1d48883b3864a82cbc10b29fec8a86ce637";
const guides116 = "79c181cd83125861446784131e7aca853a30f7d7";
const guides117 = "bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d";
const guides118 = "8800d7122cbdd03a14dc673cb9f4a569fc12303a";
const guides119 = "177b74af27e7db37629fa8f1ee4560218b68e738";
const guides120 = "0519b5bfbf3d85bc0c60209a27fa8f81e899cce5";
const guides121 = "e9fb9639b8a8b7717fdd76c36bb5f99cda22e191";
const guides122 = "2051452c2abb4de0364ffe7305ead19b773d03f9";
const guides123 = "a6fbdea1405ff03a424fd40a59d3da83f0041d4f";
const guides124 = "1d4ca290eee96e4ee0a0c4acefd8422429becc4a";
const guides125 = "63222517eca4e6791fbdef9304efe8ff0d26ed83";
const guides126 = "fb45144eec3a28daaca860682dd626c4e725a45d";
const guides127 = "ae46968be765a4577c1ed9eb2e9374cc815ded3f";
const guides128 = "d60d3f115d0c3ddbb2736867ce381280052f75ac";
const guides129 = "fceb35aa7c98e2a50b927c4b143e514a0c793ff1";
const guides130 = "fb180ff9bdf385f9ad094418c2cef8fc50155b56";
const guides131 = "99ba210e9deef9ef9806b7b00c817ae5c70b77cf";
const guides132 = "0ed9f8dd3c554dc2d35420c3a279f4fceecbd982";
const guides133 = "cc412ece945e0d97b95ef4268c59c0c6e9ca9896";
const guides134 = "ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba";
const githubCopies = new Map([
  [django + "@" + guides134, {
    ref: guides134,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "9987e86bc2c673ccc42295dcd39c0c08a32675ecc8b7340e8e2d9ecf7436f8cc",
    size: 7993,
  }],
  [django + "@skills-v1.34.0", {
    ref: "refs/tags/skills-v1.34.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "2199738582b54d2dc5086cd7dbf756b0c681393eb4f9b9e7e4da839aaae4b39d",
    size: 7917,
  }],
  [forecast + "@" + guides134, {
    ref: guides134,
    source: "5f3f04509950e8c8c534e340cab19c5f2d60650850f590da0c7ec24f71fcd014",
    installed: "ec830b7d3c522692402d43a4d80509d91b445dd613f3afb28964048661c76591",
    size: 32393,
  }],
  [forecast + "@skills-v1.34.0", {
    ref: "refs/tags/skills-v1.34.0",
    source: "5f3f04509950e8c8c534e340cab19c5f2d60650850f590da0c7ec24f71fcd014",
    installed: "dbac4dd642ca9b6da60964342cdd2a431eec88b9deb459090c17402410edf2d7",
    size: 32317,
  }],
  [implementation + "@" + guides134, {
    ref: guides134,
    source: "bd4f510b4ea6c8800476087c578eefc97d8ede6c40f10ac0a42fcae3611b64d4",
    installed: "92c9392abec80f055c3cfaa98dfa41f09c22d0fb628a197c964bc64c8078631a",
    size: 32273,
  }],
  [implementation + "@skills-v1.34.0", {
    ref: "refs/tags/skills-v1.34.0",
    source: "bd4f510b4ea6c8800476087c578eefc97d8ede6c40f10ac0a42fcae3611b64d4",
    installed: "93d0cc95a76efb8b35b1328a109af7ead86bcdbd98bcbff4257c7aca4c56bf11",
    size: 32197,
  }],
  [pydantic + "@" + guides134, {
    ref: guides134,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "c3cc2bdfcaf38e1210d7496da666856e773f208e0d7edc22d9485a745a286245",
    size: 4752,
  }],
  [pydantic + "@skills-v1.34.0", {
    ref: "refs/tags/skills-v1.34.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "65b50f2f41b8c7d8f3edb533a001d7ec6167b2e762ac1d056861f3a7b9b51966",
    size: 4676,
  }],
  [approval + "@" + guides134, {
    ref: guides134,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "3b913a21b5d252d4fde855423b54631c3cfa7d37a94587e84186004014bbf72b",
    size: 6130,
  }],
  [approval + "@skills-v1.34.0", {
    ref: "refs/tags/skills-v1.34.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "33c51bb19ff0f2840be0461ec556164eac0bba6d8ec00bdd4ce8506a4ff467c4",
    size: 6054,
  }],
  [django + "@" + guides133, {
    ref: guides133,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "7dd103f878b1f24587409edda495188d2339c2cd959c80ec39279ed8297b6405",
    size: 7993,
  }],
  [django + "@skills-v1.33.0", {
    ref: "refs/tags/skills-v1.33.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "db10a7e540e9cffc15cc07be19878a7d99ea9eb519d6f24526c33c4cf7ad8212",
    size: 7917,
  }],
  [forecast + "@" + guides133, {
    ref: guides133,
    fixture: "1.33.0",
    source: "fe19c821888af69e821c739888535ac256b1ecf835672e6e3c7bbcc2d4ac1102",
    installed: "0adc2730e65e14c6731062ba642fa6107437dba2111bf5a3c58584629509f254",
    size: 32469,
  }],
  [forecast + "@skills-v1.33.0", {
    ref: "refs/tags/skills-v1.33.0",
    fixture: "1.33.0",
    source: "fe19c821888af69e821c739888535ac256b1ecf835672e6e3c7bbcc2d4ac1102",
    installed: "0a5d84b865ed38f70bcea83c150a068d23c8fea1c6dc77dbabe471a19f744486",
    size: 32393,
  }],
  [implementation + "@" + guides133, {
    ref: guides133,
    fixture: "1.33.0",
    source: "c51c0756003be6b8fc2850ef26ed5365871b64f077c29cd3fd88bc994ca05c25",
    installed: "0738591d131b17f64ba393716430da74003d8ac90daa184414ef191ebfe4b658",
    size: 32077,
  }],
  [implementation + "@skills-v1.33.0", {
    ref: "refs/tags/skills-v1.33.0",
    fixture: "1.33.0",
    source: "c51c0756003be6b8fc2850ef26ed5365871b64f077c29cd3fd88bc994ca05c25",
    installed: "b95e0ee295ad3ac427b7ae4251618dfef2ef2e66d811bc59eafc48eeef1fff2a",
    size: 32001,
  }],
  [pydantic + "@" + guides133, {
    ref: guides133,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "f62db6c3f674e85b60a442683d68279ae01bcbb2f01bbb048c065dd926f95724",
    size: 4752,
  }],
  [pydantic + "@skills-v1.33.0", {
    ref: "refs/tags/skills-v1.33.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "3e77a812d6279832c6ba7b1909c15d3469d62a1f63c35865861138cc1a64abf2",
    size: 4676,
  }],
  [approval + "@" + guides133, {
    ref: guides133,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "16f9158d33fa3841d6dd4b1d9f594c1507673a77102c4404c8dd608326efeadf",
    size: 6130,
  }],
  [approval + "@skills-v1.33.0", {
    ref: "refs/tags/skills-v1.33.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "ecff65092559b86df7bd0d20d238b5005d82cbaf3c02c3f48066dbfe698c1788",
    size: 6054,
  }],
  [django + "@" + guides132, {
    ref: guides132,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "1fb73d830d499f787fcf56f9dd9a49208f83d4a7b19b9ebcba406334ee3f387f",
    size: 7993,
  }],
  [django + "@skills-v1.32.0", {
    ref: "refs/tags/skills-v1.32.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "061e647f91ec5ae83d5eb568c7b1ab534a95fbcb9250b6c908ec809a57d2ef40",
    size: 7917,
  }],
  [forecast + "@" + guides132, {
    ref: guides132,
    fixture: "1.32.0",
    source: "6dff8bee7577d57f98cdd2c554ee984489edd65468a6f3d4fa2321edf92617ab",
    installed: "918fdfd249fb67f97ed872dbfafa221518ea6694d9f74ea7e967789ce823139b",
    size: 29918,
  }],
  [forecast + "@skills-v1.32.0", {
    ref: "refs/tags/skills-v1.32.0",
    fixture: "1.32.0",
    source: "6dff8bee7577d57f98cdd2c554ee984489edd65468a6f3d4fa2321edf92617ab",
    installed: "00dfcc8882f9922f6003ef65b8fc91042a4996eef0d3fb04d174f1f4c7556931",
    size: 29842,
  }],
  [implementation + "@" + guides132, {
    ref: guides132,
    fixture: "1.32.0",
    source: "7012734905b34285c26f4dfb6283f8d45b6947856b09b8ca5f3a1acf47389685",
    installed: "e7525b170d87496bd65d5c760eae147b45ccc01cea1a297f61b68e624d9ff8e5",
    size: 32935,
  }],
  [implementation + "@skills-v1.32.0", {
    ref: "refs/tags/skills-v1.32.0",
    fixture: "1.32.0",
    source: "7012734905b34285c26f4dfb6283f8d45b6947856b09b8ca5f3a1acf47389685",
    installed: "b9d83ab93492479aa333448ea7757eb2b19415c20350a99d25d46cc08cc03107",
    size: 32859,
  }],
  [pydantic + "@" + guides132, {
    ref: guides132,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "cb23ce6c483bd001b0d4453660a6d6f00ebcdba264228dfe11ff8a6be5fc9a01",
    size: 4752,
  }],
  [pydantic + "@skills-v1.32.0", {
    ref: "refs/tags/skills-v1.32.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "8e0c7bf0e7c45b64e8e76ca2f347166e4cacf464d95dde9586c0c870682f13d3",
    size: 4676,
  }],
  [approval + "@" + guides132, {
    ref: guides132,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "20cf7d9e5f806e08dcafc0d199601f999c4c72b53c5f5e5923618a4814cda1d2",
    size: 6130,
  }],
  [approval + "@skills-v1.32.0", {
    ref: "refs/tags/skills-v1.32.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "7b19eed803e7a57fbe24a32851d0af5cc4a6a02446635cb0dcaaa7cc6e78a0c3",
    size: 6054,
  }],
  [django + "@" + guides131, {
    ref: guides131,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "6f824e1686f69852ff49e32b102b1ab21c0c1e2c9d2dfcdd4dcfe061014d354f",
    size: 7993,
  }],
  [django + "@skills-v1.31.0", {
    ref: "refs/tags/skills-v1.31.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "552fa27004b42f8479f059190a4e78c762cae009342f3274c5a845f57949bf7e",
    size: 7917,
  }],
  [forecast + "@" + guides131, {
    ref: guides131,
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "c3bb57c7e4a2f0fa5f52f24596afb33e90dcda1fed82bcc136b1a3af4de7ee12",
    size: 27623,
  }],
  [forecast + "@skills-v1.31.0", {
    ref: "refs/tags/skills-v1.31.0",
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "16e51938258ce9c86f92f6bf6e06b29215989ad1f20df92c9febc2f08a1e434f",
    size: 27547,
  }],
  [implementation + "@" + guides131, {
    ref: guides131,
    fixture: "1.31.0",
    source: "9941b6ac0f9c214ab9ec14f7809ad47693d36cd352ecc4a60a5d56af5e34b304",
    installed: "bfd6b24c03711ac8f6dae1d12342fa00611dcf7268e3d1d562301c4cad4788c9",
    size: 32704,
  }],
  [implementation + "@skills-v1.31.0", {
    ref: "refs/tags/skills-v1.31.0",
    fixture: "1.31.0",
    source: "9941b6ac0f9c214ab9ec14f7809ad47693d36cd352ecc4a60a5d56af5e34b304",
    installed: "ef44641aaa9d6ddbc9d4ad1751452321c5f996a06956725b2da2fcc3ea3212eb",
    size: 32628,
  }],
  [pydantic + "@" + guides131, {
    ref: guides131,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "e7893f59b00a64733b9ca582a4ed51854e6b16588557af0dcebade942fd0cc70",
    size: 4752,
  }],
  [pydantic + "@skills-v1.31.0", {
    ref: "refs/tags/skills-v1.31.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "46cdf9b878622084fe009a623e2ca57bcf21fdaee55f82a6226b6652d4cd7a36",
    size: 4676,
  }],
  [approval + "@" + guides131, {
    ref: guides131,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "f41ddc869798df323c3ede0ef370bd5ae643822cad046f0c03d8239f8b0966d2",
    size: 6130,
  }],
  [approval + "@skills-v1.31.0", {
    ref: "refs/tags/skills-v1.31.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "c108ca7a2542a1f09ef36579d9250695c6a08092919a5d68fdb7960c7aff1d0d",
    size: 6054,
  }],
  [django + "@" + guides130, {
    ref: guides130,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "c207325233ed006f9d2e43dfe5c94e9ec3a0284b4f975ffe18ced306b5c1b274",
    size: 7993,
  }],
  [django + "@skills-v1.30.0", {
    ref: "refs/tags/skills-v1.30.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "dac09388b223c2c1de849dafb3573aaa46fd6b7b636e76cac57de754ab609e25",
    size: 7917,
  }],
  [forecast + "@" + guides130, {
    ref: guides130,
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "0ed16db5e70a36d615057d4dd35dd27ffb23d5bf8989e0867be90283f8974e04",
    size: 27623,
  }],
  [forecast + "@skills-v1.30.0", {
    ref: "refs/tags/skills-v1.30.0",
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "c999fc05504adc2892a369b2745aa255963c49c71955cbb2583214970b524399",
    size: 27547,
  }],
  [implementation + "@" + guides130, {
    ref: guides130,
    fixture: "1.30.0",
    source: "22adc33ab08f64fd8ce987ed26544b6a6ef3600748e6836307ba88b4ee2424d3",
    installed: "a2ff5ebbccb980209b229eecd04d90c51c13bb3a8c157b5527e72ef4709d14ce",
    size: 32641,
  }],
  [implementation + "@skills-v1.30.0", {
    ref: "refs/tags/skills-v1.30.0",
    fixture: "1.30.0",
    source: "22adc33ab08f64fd8ce987ed26544b6a6ef3600748e6836307ba88b4ee2424d3",
    installed: "f62e5bab2f170cedab6a94a03763040fc4456ba6046fc169e5a4288a77eeae6c",
    size: 32565,
  }],
  [pydantic + "@" + guides130, {
    ref: guides130,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "363b71c3c259023c118bf8e9892849bd261c8d4dd8705f5868c83484a299d16b",
    size: 4752,
  }],
  [pydantic + "@skills-v1.30.0", {
    ref: "refs/tags/skills-v1.30.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "62d060ea5283219b9e90c3eec0d25516df92a87f6b6c1320bb1836a84f0795e2",
    size: 4676,
  }],
  [approval + "@" + guides130, {
    ref: guides130,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "cc914f0024928b0b911731346127aab50e42bee4d0df4a700eb603c9d3f6c749",
    size: 6130,
  }],
  [approval + "@skills-v1.30.0", {
    ref: "refs/tags/skills-v1.30.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "3c21bb6cd3b33fa68504c20c15ebd44fc0a9fc7972d784e89228fa5ba29324ad",
    size: 6054,
  }],
  [django + "@" + guides129, {
    ref: guides129,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "c2a2c30c583487a9cea60d1eb6380cda99152cd93ca7f7525937090c468764d6",
    size: 7993,
  }],
  [django + "@skills-v1.29.0", {
    ref: "refs/tags/skills-v1.29.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "8dd4a93f7eaba8c27ebca291487ae21fdc56da7f1ebc3b3a0f56812899d251a3",
    size: 7917,
  }],
  [forecast + "@" + guides129, {
    ref: guides129,
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "4939f9d0c0ecc3be67d86ffaae390738d646a6fc1a2a26cc8d97c0fbf03da4b6",
    size: 27623,
  }],
  [forecast + "@skills-v1.29.0", {
    ref: "refs/tags/skills-v1.29.0",
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "05039e78255a24b65969e2f5c61c9b59d63ab877e7a1d651b31e577eb44b2e06",
    size: 27547,
  }],
  [implementation + "@" + guides129, {
    ref: guides129,
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "5d2ef0bd6adefe092097ae75b59d685d02495cc12a59e391f604f2aa2a5ff688",
    size: 32278,
  }],
  [implementation + "@skills-v1.29.0", {
    ref: "refs/tags/skills-v1.29.0",
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "29013807013f6de582aaeb07b494ccaedbc43183cea282077f7f481a53f07e7e",
    size: 32202,
  }],
  [pydantic + "@" + guides129, {
    ref: guides129,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "8ef7cffae6daca70ebbe8d09164779da5fdcc7944262c192d7a3eab73acea806",
    size: 4752,
  }],
  [pydantic + "@skills-v1.29.0", {
    ref: "refs/tags/skills-v1.29.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "9832f2ca417b0c9bdd28cd0387834ff9511c602b7a82a90e5f973e288ad3b726",
    size: 4676,
  }],
  [approval + "@" + guides129, {
    ref: guides129,
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "adf34c21ee2a4bab7c824d1dc84da3811298cf5e18fb0c64480d5bafb70da187",
    size: 6130,
  }],
  [approval + "@skills-v1.29.0", {
    ref: "refs/tags/skills-v1.29.0",
    source: "3060592fc7c480e3fe532fcca5888ad8cb5ccaf44b963228cf0863cfeded6b0b",
    installed: "1a86d4c9a3f0221f89999db8e5bb33efc2551d105c6237caebe21b0b1e780ec4",
    size: 6054,
  }],
  [django + "@" + guides128, {
    ref: guides128,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "d4ec4f375f96c002eb01f698eb30eb3883bc93aa3be2aff680fd8e9316070ec4",
    size: 7993,
  }],
  [django + "@skills-v1.28.0", {
    ref: "refs/tags/skills-v1.28.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "01ee2d7320130d7a5e47f112c01f953b7f69bb70007df567679c477e180d1a1e",
    size: 7917,
  }],
  [forecast + "@" + guides128, {
    ref: guides128,
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "5b7b24cb273b39b3d2f5ff5ac908862a4310f892c1d8b868e0324f56d7f3f16f",
    size: 27623,
  }],
  [forecast + "@skills-v1.28.0", {
    ref: "refs/tags/skills-v1.28.0",
    fixture: "1.31.0",
    source: "d128e0483df1941ff2517ec60951e20d48eeaba7f877150efee1c78eccf17eb1",
    installed: "e1de0b20041ecf855e1ae8b8eab343f4d195a5626baf79d5f7df7bc6f86c5efd",
    size: 27547,
  }],
  [implementation + "@" + guides128, {
    ref: guides128,
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "01139b87c58907a9e61ed8d0fd130b23d8f405a249ca4526e4591ac739b34f4b",
    size: 32278,
  }],
  [implementation + "@skills-v1.28.0", {
    ref: "refs/tags/skills-v1.28.0",
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "6cd61652d4e0e8b0324dc1821acf73d099346bcbc0c9e7fb9ec35465921a3d94",
    size: 32202,
  }],
  [pydantic + "@" + guides128, {
    ref: guides128,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "d3eba8e915a485b4fc1de3a9db628275462c66c92ccb822e69f60376cac16a6b",
    size: 4752,
  }],
  [pydantic + "@skills-v1.28.0", {
    ref: "refs/tags/skills-v1.28.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "739d43aa374efd62707498806e5beb6141fe2d8fae982cf8b21426c69dcdfd16",
    size: 4676,
  }],
  [django + "@" + guides127, {
    ref: guides127,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "67c1fcce9a0b6e57008714d5eef36b9d7c3eed1ec73528988a289bbe326f458d",
    size: 7993,
  }],
  [django + "@skills-v1.27.0", {
    ref: "refs/tags/skills-v1.27.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "ed379cf7127f88883eb7024dc40a7f41927aad8aec4da920cecb2006dce62b7f",
    size: 7917,
  }],
  [forecast + "@" + guides127, {
    ref: guides127,
    fixture: "1.27.0",
    source: "5626da43316abd46660c2ec2fb1328e03ad349b6a9028ab3b1a2a8811a51aa41",
    installed: "2b279d916bfd7e0c7b9d4352d3b66ff385e4a7c4a10498d9fa835e9e73ffaff4",
    size: 25399,
  }],
  [forecast + "@skills-v1.27.0", {
    ref: "refs/tags/skills-v1.27.0",
    fixture: "1.27.0",
    source: "5626da43316abd46660c2ec2fb1328e03ad349b6a9028ab3b1a2a8811a51aa41",
    installed: "f405001284c5f47ab073224316a306c903b25ab4ad24ab834e4489f8427db976",
    size: 25323,
  }],
  [implementation + "@" + guides127, {
    ref: guides127,
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "d9896f066d3f86e7cb65715547d639e1ed07d30c42483df4434e74c7ca3f5120",
    size: 32278,
  }],
  [implementation + "@skills-v1.27.0", {
    ref: "refs/tags/skills-v1.27.0",
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "d4e8925c308c4459489efd7dd0edb4e48b956f7f5089a0af98ce2f19b7b2559f",
    size: 32202,
  }],
  [pydantic + "@" + guides127, {
    ref: guides127,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "9a3e0e53f2be4a179e0b14fbf057d7766119a23b80fb5fb249c2820a111f5545",
    size: 4752,
  }],
  [pydantic + "@skills-v1.27.0", {
    ref: "refs/tags/skills-v1.27.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "babe9fa2b426117aae190c4e87b815ad9d8db2a1bdcf67f4f7c34e76704d151e",
    size: 4676,
  }],
  [django + "@" + guides126, {
    ref: guides126,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "32e4239b553b8a3e45ae62750ed58464e7590501ea79e962498328374ac26ade",
    size: 7993,
  }],
  [django + "@skills-v1.26.0", {
    ref: "refs/tags/skills-v1.26.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "db7179acc7fe733f0b844c8d329e59ba5c837a8ab93767b1f7de025ff5de12a2",
    size: 7917,
  }],
  [forecast + "@" + guides126, {
    ref: guides126,
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "df9f0909987589235307342b512cfa77f7f6cc51709e1f9f577b57648e0dc829",
    size: 24097,
  }],
  [forecast + "@skills-v1.26.0", {
    ref: "refs/tags/skills-v1.26.0",
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "a06a787e1cdea6e1638e0d3f36f5411de9f9a8b0a3b72d036e6f631c028abc97",
    size: 24021,
  }],
  [implementation + "@" + guides126, {
    ref: guides126,
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "a0b80daf57563af7c3e7e6069e0de73398b7cc246696f38d9dfccbaf4b343983",
    size: 32278,
  }],
  [implementation + "@skills-v1.26.0", {
    ref: "refs/tags/skills-v1.26.0",
    fixture: "1.29.0",
    source: "51ef14a6e395d2e068d61086a3fa1caedee165e403786b693a51181b277d2a9b",
    installed: "5d4d04018d90fe856f6cc739a1553e36d9a44aa550a456d74bed11df576ab69c",
    size: 32202,
  }],
  [pydantic + "@" + guides126, {
    ref: guides126,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "814515efe40727445f8381da8b170b6074d9d7593802ca9f2b5bcd0e33ce69fd",
    size: 4752,
  }],
  [pydantic + "@skills-v1.26.0", {
    ref: "refs/tags/skills-v1.26.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "033584448265a526a1767f6b3dd2ef1cc868bf8ed4c176273d7c84db6edc9b50",
    size: 4676,
  }],
  [django + "@" + guides125, {
    ref: guides125,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "10d7230735586fe0c8eddc5e92f426cfdb6dc7bb9210a084bc1d68cc50fd71f1",
    size: 7993,
  }],
  [django + "@skills-v1.25.0", {
    ref: "refs/tags/skills-v1.25.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "b40ea3c43021c4ad953d70f6d7735b468a9fd9706eb0351f5bf175b30308a3df",
    size: 7917,
  }],
  [forecast + "@" + guides125, {
    ref: guides125,
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "e0a2a0707e5cc158f2492f876445cfada7a6cd78be004ee1a3b316b192cd204e",
    size: 24097,
  }],
  [forecast + "@skills-v1.25.0", {
    ref: "refs/tags/skills-v1.25.0",
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "c5ab880a81b26142daba020e2f465841a56b73174d42c554cdf57fb728aa396f",
    size: 24021,
  }],
  [implementation + "@" + guides125, {
    ref: guides125,
    fixture: "1.24.0",
    source: "339ea15db9c2ee7f8cf3eb2bbde46ce80bf251a192ecd7fe71e5c5b4d6118b03",
    installed: "ee3dfbc64ad62c38a9b4cf1d96b6547ab3b07b85910d76c87a10a2f9814eb2a2",
    size: 32629,
  }],
  [implementation + "@skills-v1.25.0", {
    ref: "refs/tags/skills-v1.25.0",
    fixture: "1.24.0",
    source: "339ea15db9c2ee7f8cf3eb2bbde46ce80bf251a192ecd7fe71e5c5b4d6118b03",
    installed: "d46cfc8c82e8e6d35b7f74365bd6f9a4f15dd612ae509b5d5dd522abe62067b3",
    size: 32553,
  }],
  [pydantic + "@" + guides125, {
    ref: guides125,
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "daf6039188e131d8e12ddd939e7c43fb50b1383abbda4b7f2ba1ccec824eefe6",
    size: 4752,
  }],
  [pydantic + "@skills-v1.25.0", {
    ref: "refs/tags/skills-v1.25.0",
    source: "9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc",
    installed: "aa7ea07c2d51270d70969d3e037dde5fa51d620bb57c3a3783aca2989cda63e6",
    size: 4676,
  }],
  [django + "@" + guides124, {
    ref: guides124,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "f9138745b1518afa68a652be613579271294baadde9eff5227e8bbca0a1ece14",
    size: 7993,
  }],
  [django + "@skills-v1.24.0", {
    ref: "refs/tags/skills-v1.24.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "8daeecc68b10054f87cc65335d3d93a6ebdee5dda9363886e30b3ee544934c04",
    size: 7917,
  }],
  [forecast + "@" + guides124, {
    ref: guides124,
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "9871aa810ea9450a32605745c131b4e88b8ca615cd87c53f43fa5bfb0c0e9775",
    size: 24097,
  }],
  [forecast + "@skills-v1.24.0", {
    ref: "refs/tags/skills-v1.24.0",
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "55f1e336fb06923c9ea8929aa36396b147cf449a71ec41ae26e724ba26b3cc99",
    size: 24021,
  }],
  [implementation + "@" + guides124, {
    ref: guides124,
    fixture: "1.24.0",
    source: "339ea15db9c2ee7f8cf3eb2bbde46ce80bf251a192ecd7fe71e5c5b4d6118b03",
    installed: "500a6d7e07601a112f9900327d062eea9e2fbd37ce3fdc66e199464b93115b74",
    size: 32629,
  }],
  [implementation + "@skills-v1.24.0", {
    ref: "refs/tags/skills-v1.24.0",
    fixture: "1.24.0",
    source: "339ea15db9c2ee7f8cf3eb2bbde46ce80bf251a192ecd7fe71e5c5b4d6118b03",
    installed: "63d409135ae83a981148cbba17894bc5d65ae0437f85a25561c3bb9f8a6f0e46",
    size: 32553,
  }],
  [django + "@" + guides123, {
    ref: guides123,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "85f0dd32ee789849e0fb41bd79a48320ca62a068dc30c9deb6bc9a130ab9c01f",
    size: 7993,
  }],
  [django + "@skills-v1.23.0", {
    ref: "refs/tags/skills-v1.23.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "938195789c47830670559aebff2146a72530cf8e2e60c6e939ca61c2f9bc825b",
    size: 7917,
  }],
  [forecast + "@" + guides123, {
    ref: guides123,
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "be258b590a7ede40beb0471cd66d021aa31c39af7811826411aef986cc725924",
    size: 24097,
  }],
  [forecast + "@skills-v1.23.0", {
    ref: "refs/tags/skills-v1.23.0",
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "801b17f6b925b0a2452d7e221538da9a45fc003666260367352c35ca1fcf8120",
    size: 24021,
  }],
  [implementation + "@" + guides123, {
    ref: guides123,
    source: "b26544750e58955830698bd0ddfcd9dd616077f50a6ea8e3497bc4d80bce6578",
    fixture: "1.23.0",
    installed: "3c11dfc6671eacac35e2c0b18477ecdc6c1f0aee042aea21fd1c71ed2496b8ef",
    size: 31940,
  }],
  [implementation + "@skills-v1.23.0", {
    ref: "refs/tags/skills-v1.23.0",
    source: "b26544750e58955830698bd0ddfcd9dd616077f50a6ea8e3497bc4d80bce6578",
    fixture: "1.23.0",
    installed: "2067dd7717f9ce5f113a76799ba3fff18cae00fa7f94dbf4038f5a132a170006",
    size: 31864,
  }],
  [django + "@" + guides122, {
    ref: guides122,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "4bbcc01c1cc073ef881c77eb73fce0fa8fcbe88e79abd8aba49df0e060de0aea",
    size: 7993,
  }],
  [django + "@skills-v1.22.0", {
    ref: "refs/tags/skills-v1.22.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "0da080276dd513eab0bcaab1154f9b416e1d77423ef0f9703c28a9e7d1fee3db",
    size: 7917,
  }],
  [forecast + "@" + guides122, {
    ref: guides122,
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "1fbee08a8feda9a0c61c51c036f851a398de84b5b59d29c53d0f41724fa05f7a",
    size: 24097,
  }],
  [forecast + "@skills-v1.22.0", {
    ref: "refs/tags/skills-v1.22.0",
    fixture: "1.22.0",
    source: "34ab1699c2408f4414d710bad0acf74cc49704ca08076cc93c3008415e00e502",
    installed: "d7e3597f1b732600fd3e78369922bbb1045e15822753095b9c435fe95f248bdd",
    size: 24021,
  }],
  [implementation + "@" + guides122, {
    ref: guides122,
    source: "6654a29b5f008da5058c9869d55240c7ba191ec4ca8bfdf47f6f5229ab8ec60b",
    fixture: "1.22.0",
    installed: "79d2f17126875c4cd2a93d4b7eed9b8bbfeb5a3388176d02952c255a13b5e36b",
    size: 30368,
  }],
  [implementation + "@skills-v1.22.0", {
    ref: "refs/tags/skills-v1.22.0",
    source: "6654a29b5f008da5058c9869d55240c7ba191ec4ca8bfdf47f6f5229ab8ec60b",
    fixture: "1.22.0",
    installed: "e584fd8a52a50a2f009b733f7a70e02ffb671fbf41b6ba7be819d5714db573d2",
    size: 30292,
  }],
  [django + "@" + guides121, {
    ref: guides121,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "65d8f59b46abd67305a5c55a7da7eac1b4ee33bcc408b8c721f05a7c4890d7f3",
    size: 7993,
  }],
  [django + "@skills-v1.21.0", {
    ref: "refs/tags/skills-v1.21.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "09b36ca418553d4cdd54130ca6bd2599ce092bc5c363e0b66a804f64affd6cae",
    size: 7917,
  }],
  [forecast + "@" + guides121, {
    ref: guides121,
    source: "3da45c0809dc5b658ee3c7a4b1c932e24e707443b4db783f42e28cc9879c0ea1",
    fixture: "1.21.0",
    installed: "26cea36fb3681d13b42d840c208e3f0fd19a3d96781c3eaa4674b6a4eeddb8b1",
    size: 23239,
  }],
  [forecast + "@skills-v1.21.0", {
    ref: "refs/tags/skills-v1.21.0",
    source: "3da45c0809dc5b658ee3c7a4b1c932e24e707443b4db783f42e28cc9879c0ea1",
    fixture: "1.21.0",
    installed: "30c38522df0ecdfa434ae1451f297985319a17faddc1ebc3e005a71bdefea3bb",
    size: 23163,
  }],
  [implementation + "@" + guides121, {
    ref: guides121,
    source: "3c3f6e71eb3c3cd7efea9b86190b4403796d49154b282797daa9b433a12d6ffa",
    fixture: "1.21.0",
    installed: "865533d85e5f416616ab109aa5c80f0f4161b179634d87a6314a4e7c87b10dd5",
    size: 29648,
  }],
  [implementation + "@skills-v1.21.0", {
    ref: "refs/tags/skills-v1.21.0",
    source: "3c3f6e71eb3c3cd7efea9b86190b4403796d49154b282797daa9b433a12d6ffa",
    fixture: "1.21.0",
    installed: "8f6b2e2ea9c896fba1de40094c4d02e21ca782d9eacfdddef6f3e7a5f3f83ee3",
    size: 29572,
  }],
  [django + "@" + guides120, {
    ref: guides120,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "7a721b0398a7ef62b947bac93bb41eb1c5162c74511e3ba64fee6ee08134b9ab",
    size: 7993,
  }],
  [django + "@skills-v1.20.0", {
    ref: "refs/tags/skills-v1.20.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "b4a025d4c537ce0af78b1b687d18e46e1efac751d79460df46e632ce2188d5be",
    size: 7917,
  }],
  [forecast + "@" + guides120, {
    ref: guides120,
    source: "3da45c0809dc5b658ee3c7a4b1c932e24e707443b4db783f42e28cc9879c0ea1",
    fixture: "1.21.0",
    installed: "979d4e7f3b6a8779972e53128080c7fc3ed1cd851f9d4b1d22d4b77f60368a57",
    size: 23239,
  }],
  [forecast + "@skills-v1.20.0", {
    ref: "refs/tags/skills-v1.20.0",
    source: "3da45c0809dc5b658ee3c7a4b1c932e24e707443b4db783f42e28cc9879c0ea1",
    fixture: "1.21.0",
    installed: "6a1f814be1895fd7dd17c0949f0751d5aecb3687788e23784bc4a220713e850a",
    size: 23163,
  }],
  [implementation + "@" + guides120, {
    ref: guides120,
    source: "983e613ce02d355e7071477c7a23c434731750f015838c31fd2a24d420763436",
    fixture: "1.20.0",
    installed: "486c38a53173df5b004d53c54b00e6be60658bb4c2c01c8160a2d3c000c73d2d",
    size: 29886,
  }],
  [implementation + "@skills-v1.20.0", {
    ref: "refs/tags/skills-v1.20.0",
    source: "983e613ce02d355e7071477c7a23c434731750f015838c31fd2a24d420763436",
    fixture: "1.20.0",
    installed: "f53dbbd5ff379b6a6108dd785f495732f94f6bd9a38334d70bb666a919868f29",
    size: 29810,
  }],
  [django + "@" + guides119, {
    ref: guides119,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "c27aa896fb4af4133e4db876bac5767697bd5062473c59449cfaba08677f909b",
    size: 7993,
  }],
  [django + "@skills-v1.19.0", {
    ref: "refs/tags/skills-v1.19.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "ccbf9fa29ebcb31706b1d55590cb2384b3388f76db1d61f842295eea20ae5cd5",
    size: 7917,
  }],
  [forecast + "@" + guides119, {
    ref: guides119,
    source: "7a17138cab6b592bcc355ca216f7888d8496a67261162774024ba3bd1612a64f",
    fixture: "1.19.0",
    installed: "3d6617a0ee432acafb2651af4a2d7de8e7c23676d2372a8701c100b9d3d9fe48",
    size: 19895,
  }],
  [forecast + "@skills-v1.19.0", {
    ref: "refs/tags/skills-v1.19.0",
    source: "7a17138cab6b592bcc355ca216f7888d8496a67261162774024ba3bd1612a64f",
    fixture: "1.19.0",
    installed: "d920e93041fe0da91b722b3d66ab6b12e2c699f00f24c9751d39185518388033",
    size: 19819,
  }],
  [implementation + "@" + guides119, {
    ref: guides119,
    source: "dfa9bf770e47be57d47028ae390e23c352f92744195c9d9b20b1ba213d0470f6",
    fixture: "1.19.0",
    installed: "9a50e9d3e06469d59aa94d3db2e9a01f6d1c941da12e294308ce38b8b0a20c0f",
    size: 29920,
  }],
  [implementation + "@skills-v1.19.0", {
    ref: "refs/tags/skills-v1.19.0",
    source: "dfa9bf770e47be57d47028ae390e23c352f92744195c9d9b20b1ba213d0470f6",
    fixture: "1.19.0",
    installed: "259fe0e452c8004cdc99f5773ffa5bf7e01cdb8222c8b964ccf9ba587394461a",
    size: 29844,
  }],
  [django + "@" + guides118, {
    ref: guides118,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "420ce09662ac05a4050de41ba27ea9930e2673dc722f287ab1a724c2ed7a3cdc",
    size: 7993,
  }],
  [django + "@skills-v1.18.0", {
    ref: "refs/tags/skills-v1.18.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "710309bd276b66cc604d4e3e7d87b1136d1eb775fc16d1b2b922d6f258a724d1",
    size: 7917,
  }],
  [forecast + "@" + guides118, {
    ref: guides118,
    source: "7a17138cab6b592bcc355ca216f7888d8496a67261162774024ba3bd1612a64f",
    fixture: "1.19.0",
    installed: "1ccaebb0a998f65460d241ff3e22802e64cc4afab4960b265cd10768a703f4c1",
    size: 19895,
  }],
  [forecast + "@skills-v1.18.0", {
    ref: "refs/tags/skills-v1.18.0",
    source: "7a17138cab6b592bcc355ca216f7888d8496a67261162774024ba3bd1612a64f",
    fixture: "1.19.0",
    installed: "1798b6d128bc175bf90434a5c06179b86d75e674b4b85b8d5b878d43dad5557b",
    size: 19819,
  }],
  [implementation + "@" + guides118, {
    ref: guides118,
    fixture: "1.18.0",
    source: "b50ccb0be086a7c500d9f4e2e83d7b2a574f0e646bc660d7bcf2395bc5723de2",
    installed: "be5217320e37420e646846e2003683f2a692cb3095124bb9f73997f2397bf7a9",
    size: 29603,
  }],
  [implementation + "@skills-v1.18.0", {
    ref: "refs/tags/skills-v1.18.0",
    fixture: "1.18.0",
    source: "b50ccb0be086a7c500d9f4e2e83d7b2a574f0e646bc660d7bcf2395bc5723de2",
    installed: "c5c01a430f22ad0742d41991201359910c59ec076b64da13bc092555eb425170",
    size: 29527,
  }],
  [django + "@" + guides117, {
    ref: guides117,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "39866c539b8b793e09ca6fd1474031cea5cb082bd6bc76c1bccfee046ef4d9f3",
    size: 7993,
  }],
  [django + "@skills-v1.17.0", {
    ref: "refs/tags/skills-v1.17.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "fb4de35d0904a575ec2ca9c5b5038ec5ba34331a55ac04ad2d729fd8b4ebb80a",
    size: 7917,
  }],
  [forecast + "@" + guides117, {
    ref: guides117,
    fixture: "1.17.0",
    source: "482a71d61ffbcead70e4b6a58d190158e299303aab7772a97b566fac83a9f0c0",
    installed: "9cd97cd96d20fbe53dd41280920b267d98d92a5fa9cc4a7d8351348fecc4d6e0",
    size: 18633,
  }],
  [forecast + "@skills-v1.17.0", {
    ref: "refs/tags/skills-v1.17.0",
    fixture: "1.17.0",
    source: "482a71d61ffbcead70e4b6a58d190158e299303aab7772a97b566fac83a9f0c0",
    installed: "572137ea9da65018f4a7b6304e5187129ee4bff5a143ca536a9797a73f58ae87",
    size: 18557,
  }],
  [implementation + "@" + guides117, {
    ref: guides117,
    fixture: "1.17.0",
    source: "332bfd8a59a517732bc5665326cf85044313f7c0bc44fc1c6b1d3e18c13ba7db",
    installed: "7b0c185f441ee49481c8f9ffd290ba0f17318596c95246af0b202697d81266da",
    size: 29681,
  }],
  [implementation + "@skills-v1.17.0", {
    ref: "refs/tags/skills-v1.17.0",
    fixture: "1.17.0",
    source: "332bfd8a59a517732bc5665326cf85044313f7c0bc44fc1c6b1d3e18c13ba7db",
    installed: "9a4ad742595f51760269c8756342e94af0d3e6f3388cd41056c1ada8471e5a85",
    size: 29605,
  }],
  [django + "@" + guides116, {
    ref: guides116,
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "0fe0a40b3af13edad978ab4e2f818562567fb2631d5fb97d1f5be455f7c5d77d",
    size: 7993,
  }],
  [django + "@skills-v1.16.0", {
    ref: "refs/tags/skills-v1.16.0",
    source: "b9776b1ca1ee56001f735e1cbc17594e189b82dbfdf303b63bdb3611c8623630",
    installed: "6b4f6445ee41fe788f5da14077e58657c7f12c98e887df69ae8e9ab874f6138d",
    size: 7917,
  }],
  [forecast + "@" + guides116, {
    ref: guides116,
    fixture: "1.17.0",
    source: "482a71d61ffbcead70e4b6a58d190158e299303aab7772a97b566fac83a9f0c0",
    installed: "cd2692adadbb02d196df6b1273da07e801edf1f46448bc65e1d87c184b6623ff",
    size: 18633,
  }],
  [forecast + "@skills-v1.16.0", {
    ref: "refs/tags/skills-v1.16.0",
    fixture: "1.17.0",
    source: "482a71d61ffbcead70e4b6a58d190158e299303aab7772a97b566fac83a9f0c0",
    installed: "0ca83f2b52f54abd2fe125570f133a604d09dcbd8ce6a3c76bdff45124e5ed1c",
    size: 18557,
  }],
  [implementation + "@" + guides116, {
    ref: guides116,
    fixture: "1.16.0",
    source: "8f1414d163d023e75079d2061c55ddd91365e931925df8335d42ef2cc0836e28",
    installed: "cd0c5bb1dd81332fc2473f6584475e875a1b2ce83523ac17798e0f569d8dce60",
    size: 27117,
  }],
  [implementation + "@skills-v1.16.0", {
    ref: "refs/tags/skills-v1.16.0",
    fixture: "1.16.0",
    source: "8f1414d163d023e75079d2061c55ddd91365e931925df8335d42ef2cc0836e28",
    installed: "6cb27a8fe40cb72db9400206f3a4f6eaeb2e01e89107f8bcfad7835b9ca85246",
    size: 27041,
  }],
  [django + "@" + guides115, {
    ref: guides115,
    fixture: "1.15.0",
    source: "681cb72a94ee56e4aabd0ce044442d7a415541ab974c72f5b7e298af470901d1",
    installed: "bbdc99245f8e367c429f93190808662e2f56fbdd7dee5e5a6681348c5d1f751b",
    size: 6490,
  }],
  [django + "@skills-v1.15.0", {
    ref: "refs/tags/skills-v1.15.0",
    fixture: "1.15.0",
    source: "681cb72a94ee56e4aabd0ce044442d7a415541ab974c72f5b7e298af470901d1",
    installed: "7e2059c0d186670806c275520a28b7df6e916e099eacf905cfc268a98c96afe0",
    size: 6414,
  }],
  [forecast + "@" + guides115, {
    ref: guides115,
    fixture: "1.15.0",
    source: "3cbc51b9d2defdf58a67a391b5e042f9750433160dd09cbbdc3420c93e032208",
    installed: "ea4a41128b1270ad113450c9527c5a320a40bd47788e530a7c50cd10202ac3c6",
    size: 18236,
  }],
  [forecast + "@skills-v1.15.0", {
    ref: "refs/tags/skills-v1.15.0",
    fixture: "1.15.0",
    source: "3cbc51b9d2defdf58a67a391b5e042f9750433160dd09cbbdc3420c93e032208",
    installed: "63c34b5efd6f58ca6088d9efc1fd28b2578f68796a9689934dc914f378e6ef86",
    size: 18160,
  }],
  [implementation + "@" + guides115, {
    ref: guides115,
    fixture: "1.15.0",
    source: "044ea3981b584ec37a611ce73ef8e01fb7750d9d27af52e7947ac91b3431fa2d",
    installed: "8612571f84e48a789802c5e1f20500cb284758e005ea73d513a872b41f6c3587",
    size: 24817,
  }],
  [implementation + "@skills-v1.15.0", {
    ref: "refs/tags/skills-v1.15.0",
    fixture: "1.15.0",
    source: "044ea3981b584ec37a611ce73ef8e01fb7750d9d27af52e7947ac91b3431fa2d",
    installed: "327cfbec8d907a8e7588bda4022b505acaf244330aa187108e1fac0c246147a8",
    size: 24741,
  }],
  [forecast + "@" + guides114, {
    ref: guides114,
    fixture: "1.15.0",
    source: "3cbc51b9d2defdf58a67a391b5e042f9750433160dd09cbbdc3420c93e032208",
    installed: "61a9ffb9bc4d53782eef71be45fceaea633a08f70737349b4c51332a6bc4e3ee",
    size: 18236,
  }],
  [forecast + "@skills-v1.14.0", {
    ref: "refs/tags/skills-v1.14.0",
    fixture: "1.15.0",
    source: "3cbc51b9d2defdf58a67a391b5e042f9750433160dd09cbbdc3420c93e032208",
    installed: "75318bccfa2aef899a5944d75a7125ace13ca1da70fe0fd16576495c57742926",
    size: 18160,
  }],
  [implementation + "@" + guides114, {
    ref: guides114,
    fixture: "1.14.0",
    source: "cdcc9a0b9715ed7e29dfe33643968f9f73a39054829315cee452e96dcefdc8ba",
    installed: "2c17705fad8002355bf5f385339c3e89bd567dfcea71def0d640d3bf60308f9e",
    size: 22028,
  }],
  [implementation + "@skills-v1.14.0", {
    ref: "refs/tags/skills-v1.14.0",
    fixture: "1.14.0",
    source: "cdcc9a0b9715ed7e29dfe33643968f9f73a39054829315cee452e96dcefdc8ba",
    installed: "d072b005280c53af1c8c6c019d3fc1a5cca70ae1cc87f7ec78f2b329eff54d83",
    size: 21952,
  }],
  [forecast + "@" + guides113, {
    ref: guides113,
    fixture: "1.13.0",
    source: "cc4ae6ab95972b50d5db96cbbd1fc7adbbea65b915b3c062316bb7824ae5c62b",
    installed: "5966078b19a5af8a78a3635ef293646d1bef5f9469d037dcc88d7f5423cf6cd8",
    size: 16431,
  }],
  [forecast + "@skills-v1.13.0", {
    ref: "refs/tags/skills-v1.13.0",
    fixture: "1.13.0",
    source: "cc4ae6ab95972b50d5db96cbbd1fc7adbbea65b915b3c062316bb7824ae5c62b",
    installed: "e8d5e0cb0d21183f00c8440c9f5ee56af8d2885371f1845f9887596637090062",
    size: 16355,
  }],
  [implementation + "@" + guides113, {
    ref: guides113,
    fixture: "1.13.0",
    source: "91bcad109cfe8463ca3bbd75e954ff53f414a58ddde317781e773486706cde04",
    installed: "d8550f1fba8460d1a7bc203821b77e4677ce5771aafb72c455e85463bf8dbee0",
    size: 18440,
  }],
  [implementation + "@skills-v1.13.0", {
    ref: "refs/tags/skills-v1.13.0",
    fixture: "1.13.0",
    source: "91bcad109cfe8463ca3bbd75e954ff53f414a58ddde317781e773486706cde04",
    installed: "faaa5d97f996881037dd21ac09761cd6ee789314dad0a802bbd9bca28531184c",
    size: 18364,
  }],
  [forecast + "@" + guides112, {
    ref: guides112,
    fixture: "1.12.0",
    source: "20c8d65cd0f7ebb0e450647450e4235b7f24924b5c8774413a942f44126bbdab",
    installed: "67cf64bfded587a1ac2c7f2e5874c74ee3b0a60eee019f1871fc7466e07507d7",
    size: 13645,
  }],
  [forecast + "@skills-v1.12.0", {
    ref: "refs/tags/skills-v1.12.0",
    fixture: "1.12.0",
    source: "20c8d65cd0f7ebb0e450647450e4235b7f24924b5c8774413a942f44126bbdab",
    installed: "0a1112078a0f638ff632f01721a033b8d75188171a328dea64904a6326281fa2",
    size: 13569,
  }],
  [implementation + "@" + guides112, {
    ref: guides112,
    fixture: "1.12.0",
    source: "0ca83fb3fbbdebe7fec1e96cafa0eb1ff221b5927a2a59df9372f68f1f562e13",
    installed: "fba2384a8896c831175fb3500d2b304acf2c2e0f225d3b6b5c588505124091ad",
    size: 17317,
  }],
  [implementation + "@skills-v1.12.0", {
    ref: "refs/tags/skills-v1.12.0",
    fixture: "1.12.0",
    source: "0ca83fb3fbbdebe7fec1e96cafa0eb1ff221b5927a2a59df9372f68f1f562e13",
    installed: "4f3e2fba303eeccc5be32bbd74839bed8d80b760d8dcac30c460c52c4af640b3",
    size: 17241,
  }],
  [pinnedForecast, {
    ref: calculationRef,
    fixture: "c0c9886",
    source: "14e71402195c2efd2ec5ac69e57550a17f965378e02cbf2f9e6d60b631347c4f",
    installed: "b092a98889dd48a3028789782bbd2438b81a261b3a0c646c66447bac48aaf30c",
    size: 11570,
  }],
  [forecast + "@skills-v1.11.0", {
    ref: "refs/tags/skills-v1.11.0",
    fixture: "c0c9886",
    source: "14e71402195c2efd2ec5ac69e57550a17f965378e02cbf2f9e6d60b631347c4f",
    installed: "9a184e3668a5fd0553ef6c1c848170f6ee737d60ccb6cfe2faffdb97e968e9cd",
    size: 11494,
  }],
  [forecast + "@skills-v1.10.0", {
    ref: "refs/tags/skills-v1.10.0",
    fixture: "534e444",
    source: "3f5ecb13a70490cffb5345effae2a01a4b9e93c7b6ccca753a713da06cc95727",
    installed: "e1d55dbd3e4866ac5f73d7bd35688daed42d7bbedaed1060416e55ee1e2dac15",
    size: 9684,
  }],
  [forecast + "@" + forecastRef, {
    ref: forecastRef,
    fixture: "534e444",
    source: "3f5ecb13a70490cffb5345effae2a01a4b9e93c7b6ccca753a713da06cc95727",
    installed: "cef6884f6274af3aefc15115f283c64deca29972cc1502944439c3bc63ea4c72",
    size: 9760,
  }],
  [forecast + "@" + editableForecastRef, {
    ref: editableForecastRef,
    fixture: "25fed65",
    source: "468e1dd9288b9682bbe3e09428295424e2b876e4edab85700c4bd442397cf6b3",
    installed: "535c1101124225655abc00231c4dda85107104b3fddbe20c014d4935f5352f32",
    size: 9049,
  }],
  [forecast + "@" + approvalForecastRef, {
    ref: approvalForecastRef,
    fixture: "148c67d",
    source: "7b586542b53da1f5a7b73a982fba3f0ff5399c6f30baaa90997ec2bfefb374fb",
    installed: "0016cd29af3b0c3d56ad1743163a7d50bca79837bf61a433266aa8e3d6a1448b",
    size: 8317,
  }],
  [forecast + "@" + standaloneForecastRef, {
    ref: standaloneForecastRef,
    fixture: "1.5.0",
    source: "d8b11d83a59197c6c9e616bce264c0559c434603e38fa7a194796af0910b945d",
    installed: "6722e109481fc0417894083a26edbd2368904ceacc6c49fe843d5ea495062824",
    size: 6684,
  }],
  [forecast + "@" + waitForecastRef, {
    ref: waitForecastRef,
    fixture: "1.4.0",
    source: "ac5ac0e2e0b9064c38414028957b4720719c9674494026ed904fe054cb863287",
    installed: "1684cc655a1e6a0e89bed389b41b06daeb9cf14fa7f2b99ba7753188c4fc3073",
    size: 6257,
  }],
  [forecast + "@" + releaseForecastRef, {
    ref: releaseForecastRef,
    fixture: "1.3.0",
    source: "e1838bb9684014f369c1bb20d2a7e3190cf1ce073d3477901f6578e184cb2f4b",
    installed: "289249257439408a77ab0a87c1d7d94727e11a0b813f5281a3f772a00a6265a5",
    size: 4920,
  }],
  [forecast + "@" + previousForecastRef, {
    ref: previousForecastRef,
    fixture: "1.3.0",
    source: "e1838bb9684014f369c1bb20d2a7e3190cf1ce073d3477901f6578e184cb2f4b",
    installed: "6ad849660e30fef3a9c5164689c431fef5636e73d7b28bfd52b8bf0002aaf6e5",
    size: 4920,
  }],
  [taggedWorker, {
    ref: "refs/tags/skills-v1.11.0",
    fixture: "1.10.0",
    source: "303f445f8ea084abcfc1be7f156682506059938ba8643faae76c00235c352fd9",
    installed: "4910b769e814658e9d57145e849533990e2beb7dffcdadf0a92346c58dec1f5e",
    size: 11448,
  }],
  [previousWorkerTag, {
    ref: "refs/tags/skills-v1.10.0",
    fixture: "1.10.0",
    source: "303f445f8ea084abcfc1be7f156682506059938ba8643faae76c00235c352fd9",
    installed: "b3873d0968f58494f1f7da250db1f1dc1cd096f32fe07cb10df40a2557f54f6f",
    size: 11448,
  }],
  [pinnedWorker, {
    ref: workerRef,
    fixture: "1.10.0",
    source: "303f445f8ea084abcfc1be7f156682506059938ba8643faae76c00235c352fd9",
    installed: "4aaee8135841a4c83e6faf29b99dc6d61bc0ca558e0af773beea358c7ad6b055",
    size: 11524,
  }],
  [worker190, {
    ref: worker190Ref,
    fixture: "1.9.0",
    source: "5bfef0cf3a44be11a0f968e5599eb82266bbbfbecb9ef414731d145c10a99a9a",
    installed: "eeefbd789a13778b2a88de46000367557f7ce71066caf8f41d01d2f3cfd56c0e",
    size: 10695,
  }],
  [worker180, {
    ref: worker180Ref,
    fixture: "1.8.0",
    source: "1bb2031f4ec4594289dd3bd6c14ef9598c8330af5dc06a74a9a6a3ca89410bf0",
    installed: "545254c79e8d25633337d9008f2d80f8bb796279798620cbfd7d8558f224a79e",
    size: 10603,
  }],
  [worker170, {
    ref: worker170Ref,
    fixture: "1.7.0",
    source: "1ab2085a0d84f9d45926a73e9a673535f08243d76e45f57ddf394a499665b9ab",
    installed: "c524872b0a11a9fb14b2add798f7ded0f9816d590728eb434e9b8b74dd263672",
    size: 9898,
  }],
  [worker161, {
    ref: worker161Ref,
    fixture: "1.6.1",
    source: "4c13f52c155e27028cb5bc882240b64386ec10cdff0a46c533ab2994a6e82fd3",
    installed: "892082104c9fc0dea73ee034b2412eadba4e25805a63cbe6b0a536007b22ed63",
    size: 9965,
  }],
  [worker160, {
    ref: worker160Ref,
    fixture: "1.6.0",
    source: "406cee4960634bdaa0fa965ab3c3e99f2aaef843598edaf2d227a93927ef1aef",
    installed: "26d607932a836f7f8ffd43c592aa94f5cebdf106dff1bb8d953334cc2fa86743",
    size: 9991,
  }],
  [worker150, {
    ref: worker150Ref,
    fixture: "1.5.0",
    source: "ad2ad38c0b6483bf7efc8634c04d5b1c12de2fa8bd2183c152c1cac3dd002867",
    installed: "5e86144a5432fef59305c6ec4e9485fb71c3dbd6c366ccb3882da24f1b75378a",
    size: 10084,
  }],
  [worker140, {
    ref: worker140Ref,
    fixture: "1.4.0",
    source: "e8630fb1aae656b2177258419f3e2c8923f9fe0bd1b0b8c798dffd1730393f64",
    installed: "84586bf20ade660938f575df3350e4a0c866eb0edb24f83fddccdd2c8934cb85",
    size: 7995,
  }],
  [releaseWorker, {
    ref: releaseWorkerRef,
    fixture: "1.3.0",
    source: "f08d9d8779168847a24447b7fd4bc0d72927d4adde137a99c683e6057b519d8f",
    installed: "f0671079a95feb42addaa474e68a19eda9837b5f32458e815bdd8d897e78f25e",
    size: 8076,
  }],
  [previousWorker, {
    ref: previousRef,
    fixture: "1.1.0",
    source: "1f1ef83d3c79c844c87ee434db8f48b6a8afcf127ccc4e2a5e59633d5d62c84d",
    installed: "cdeac8a5545da0d9d55c0cebd660ec74b522b1e3f83935148bd8bf27d45c2f9b",
    size: 6963,
  }],
  [legacyTag, {
    ref: "refs/tags/skills-v1.0.1",
    fixture: "1.0.1",
    source: "d39d999e437187fb705966040c6b6bbe093c2b75a7fad5e764f33884a6b6012a",
    installed: "4d4944e4ff8f3ef1cdb7cc637175fa283fe4fb6f22d649b6a7d63f8c491a6158",
    size: 4091,
  }],
  [implementation, {
    ref: "fec546c12838c6d315748eb86bcc35762f2ba2db",
    fixture: "1.0.1",
    source: "d39d999e437187fb705966040c6b6bbe093c2b75a7fad5e764f33884a6b6012a",
    installed: "51a790e262ca6184d82a2c8e143d1f7c72fe96b72c82933c7d41ffb5dd7dc192",
    size: 4108,
  }],
  ["diagnose-job-retries", {
    source: "90b313ef34fa30d2401c0c90e3558ee84bfc9b43d388089747904c481c1c58b0",
    installed: "5222b67bf0d865b315faa1b7c883308e6b1c312371aee9d13ebb95c435b5ddbe",
    size: 2718,
  }],
  ["primitive-background-jobs", {
    source: "81cc9524918adfc73f123111ceb951adfd79d77bfb678907f9b54f9ec50ced0c",
    installed: "4db99b9f1f8612606e3b0b288172c857542931e3966b15d22e3ca6e81c244395",
    size: 3560,
  }],
]);
const synced = mode === "--synced-worker";
const copilot = mode === "--copilot-worker";
const rawWorker = mode === "--worker-source";
const rawForecast = mode === "--fastapi-source";
const rawDjango = mode === "--django-source";
const rawPydantic = mode === "--pydantic-source";
const rawApproval = mode === "--approval-source";
const rawSource = rawWorker || rawForecast || rawDjango || rawPydantic || rawApproval;
const github = mode === "--gh-installed";
const selection = github ? targets.shift() : undefined;
const copy = githubCopies.get(selection);
if (rawWorker) clients.set("grok", ".grok");
if (github) {
  clients.set("kiro-cli", ".kiro");
  clients.set("junie", ".junie");
  clients.set("windsurf", ".windsurf");
  for (const client of ["github-copilot", "cursor", "opencode", "amp", "cline", "gemini-cli"]) clients.set(client, ".agents");
}
if (synced || copilot) {
  // Never infer the expected revision from a project file or the installation.
  const ref = args[1] ?? workerRef;
  const selector = implementation + "@" + ref;
  const pin = githubCopies.get(selector);
  const commit = [workerRef, worker190Ref, guides112, guides113, guides114, guides115, guides116, guides117, guides118, guides119, guides120, guides121, guides122, guides123, guides124, guides125, guides126, guides127, guides128, guides129, guides130, guides131, guides132, guides133, guides134].includes(ref);
  const tagged = copilot && selector !== legacyTag && pin?.ref === "refs/tags/" + ref;
  assert(offline && args.length <= 2 && (commit || tagged),
    "From the project root, use --offline " + mode + " with an optional reviewed revision");
  if (synced) await checkSyncedWorker(pin);
  else await checkCopilotWorker(pin, tagged);
} else if (args.length) {
  assert(offline && (github ? copy : rawSource || mode === "--installed") && project && targets.length &&
    targets.every(t => clients.has(t)) && new Set(targets.map(t => clients.get(t))).size === targets.length,
  "Use --offline with --installed PATH, --worker-source PATH, --fastapi-source PATH, --django-source PATH, " +
    "--pydantic-source PATH, --approval-source PATH or --gh-installed PATH SKILL[@REV] " +
    `followed by one client per directory (${[...clients.keys()].join(", ")})`);
}
async function read(path) {
  const response = await fetch(site + path, {
    redirect: "error",
    headers: { DNT: "1" },
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}
// Implementation skills contain commands and use separate pins. The two
// read-only aliases on the public site do not include them.
// Every registered GitHub install must verify a file. Keep the historical default
// for commands that omit a revision, even when a newer release is available.
const selectedGuide = selection?.split("@")[0];
if (github) {
  assert([implementation, forecast, django, pydantic, approval].includes(selectedGuide) || Object.hasOwn(aliases, selection),
    "No verifier for this GitHub install");
}
for (const [name, raw, sourceHash] of [
  [implementation, rawWorker, workerSource],
  [forecast, rawForecast, forecastSource],
  [django, rawDjango, djangoSource],
  [pydantic, rawPydantic, pydanticSource],
  [approval, rawApproval, approvalSource],
]) {
  if (!raw && selectedGuide !== name) continue;
  const dir = new URL("../skills/" + name + "/", import.meta.url);
  if (name === approval) await checkApprovalFiles(fileURLToPath(dir));
  else assert.deepEqual(await readdir(dir), ["SKILL.md"]);
  // Earlier releases retain their own source and installation metadata.
  const bytes = await readFile(copy?.fixture
    ? new URL(`./fixtures/${name}-${copy.fixture}.txt`, import.meta.url)
    : new URL("SKILL.md", dir));
  const digest = hash("sha256", bytes);
  if (raw) assert.equal(digest, sourceHash, name + " guide source changed");
  await checkCopies(name, bytes, "sha256:" + digest);
}
const skills = offline ? [] : JSON.parse(await read(index + "/index.json")).skills;
if (!offline) assert.deepEqual(skills.map(s => s.name).sort(), Object.keys(aliases).sort());
for (const [name, alias] of Object.entries(aliases)) {
  if (synced || copilot || rawSource || (github && selection !== name)) continue;
  const dir = new URL("../skills/" + name + "/", import.meta.url);
  assert.deepEqual(await readdir(dir), ["SKILL.md"]);
  const bytes = await readFile(new URL("SKILL.md", dir));
  const text = bytes.toString("utf8");
  const header = text.match(/^---\nname: ([a-z-]+)\ndescription: ([^\n]+)\n---\n/);
  assert.equal(header?.[1], name);
  // Dollar-prefixed digits are positional arguments when Claude Code loads a skill.
  assert.doesNotMatch(text, /\$\d/, "Use USD for prices in " + name);
  assert.doesNotMatch(text, /\x60\x60\x60|~~~|\b(curl|wget|npx|bash|powershell|sudo)\b|\.(mjs|sh|exe)\b|<script|\b(hooks|allowed-tools):/i);
  for (const [, target] of text.matchAll(/\]\(([^)]+)\)/g)) {
    assert.equal(new URL(target).origin, site);
    assert.ok(["/limits", "/pricing", "/background-jobs/nextjs-export-timeout"].includes(new URL(target).pathname));
  }
  if (name === "diagnose-job-retries") {
    for (const verdict of ["duplicate", "one_confirmed", "unknown"]) assert.ok(text.includes(verdict));
    assert.match(text, /read-only/);
    assert.match(text, /synthetic/);
  } else {
    assert.match(text, /no general internet access/);
    assert.match(text, /existing worker/);
    assert.match(text, /Primitive Systems maintains this guide/);
    assert.match(text, /USD 0\.0001 per billed second/);
    assert(text.includes("USD " + ((300 * 600 + 30 * 60) * 0.0001).toFixed(2)));
  }
  const digest = "sha256:" + hash("sha256", bytes);
  if (!offline) {
    const route = index + "/" + name + "/SKILL.md";
    const item = skills.find(s => s.name === name);
    assert.equal(item.url, site + route);
    assert.equal(item.type, "skill-md");
    assert.equal(item.description, header[2]);
    assert.equal(item.digest, digest);
    for (const path of [route, alias]) assert.deepEqual(await read(path), bytes, path);
  }
  await checkCopies(name, bytes, digest);
}

async function checkCopies(name, bytes, digest) {
  if (copy) assert.equal(digest, "sha256:" + copy.source, "Source changed since the pinned GitHub CLI install");
  for (const target of targets) {
    const { file } = await skillFile(project, clients.get(target), name, target);
    assert.equal((await lstat(file)).size, copy?.size ?? bytes.length, target + " " + name + " changed size");
    const saved = await readFile(file);
    assert(copy ? hash("sha256", saved) === copy.installed : bytes.equals(saved), target + " " + name + " differs from the reviewed file");
    if (target === "opencode") await checkOpenCodeProject(project, name, file);
    console.log(target, name, "matches");
  }
  if (github) console.log(name, "GitHub CLI", copy.ref ?? githubRef, "sha256:" + copy.installed);
  else console.log(name, digest, offline ? "local" : "live");
}

// OpenCode V2 resolves skills by path ID. The project's .opencode source
// outranks .agents. Check only these two project trees, never user settings.
async function checkOpenCodeProject(root, name, file) {
  const shared = join(root, ".agents", "skills");
  const incomplete = "OpenCode V2 check incomplete. Review linked or unreadable project skill paths.";
  const conflict = "OpenCode V2 may load another skill. Review project files for ID " + name;
  async function visit(dir, depth) {
    const entries = await readdir(dir, { withFileTypes: true });
    const skill = entries.find(entry => entry.name === "SKILL.md");
    if (skill?.isFile()) {
      // Even a source root can be a skill, hiding every directory below it.
      assert(dir !== shared, "OpenCode V2: .agents/skills/SKILL.md hides " + name);
      if (basename(dir) === name) assert(join(dir, "SKILL.md") === file, conflict);
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || ["node_modules", "venv", "__pycache__"].includes(entry.name)) continue;
      assert(!entry.isSymbolicLink(), incomplete);
      if (depth === 0 && entry.isFile()) assert(entry.name !== name + ".md", conflict);
      if (depth < 6 && entry.isDirectory()) await visit(join(dir, entry.name), depth + 1);
    }
  }

  try {
    await visit(shared, 0);
    let native = root;
    for (const part of [".opencode", "skills"]) {
      native = join(native, part);
      const info = await lstat(native).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!info) return;
      assert(info.isDirectory(), incomplete);
    }
    await visit(native, 0);
  } catch (error) {
    if (error.code === "ERR_ASSERTION") throw error;
    throw new Error(incomplete);
  }
}

// A matching entry point alone cannot verify the separate checks the agent reads.
async function checkApprovalFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  assert(entries.length === 2 &&
    entries.some(e => e.name === "SKILL.md" && e.isFile()) &&
    entries.some(e => e.name === "references" && e.isDirectory()),
    "Expected the approval guide and its references directory");
  const folder = join(dir, "references");
  const files = await readdir(folder, { withFileTypes: true });
  assert(files.length === 1 && files[0].name === "acceptance.md" && files[0].isFile(),
    "Expected only a regular references/acceptance.md");
  const checklist = join(folder, "acceptance.md");
  assert((await lstat(checklist)).size === 2553 &&
    hash("sha256", await readFile(checklist)) === acceptanceSource,
    "The approval checks in references/acceptance.md differ from the reviewed file");
}

async function skillFile(root, folder, name, target, allowArchive = false) {
  let installed = root;
  for (const part of [folder, "skills", name]) {
    installed = join(installed, part);
    assert((await lstat(installed)).isDirectory(), "Expected copied directories for " + target);
  }
  if (name === approval) {
    await checkApprovalFiles(installed);
    return { file: join(installed, "SKILL.md"), archive: false };
  }
  const entries = await readdir(installed, { withFileTypes: true });
  const archive = allowArchive && entries.some(e => e.name === "LICENSE" && e.isFile());
  assert(entries.length === (archive ? 2 : 1) && entries.some(e => e.name === "SKILL.md" && e.isFile()),
    target + " " + name + " should contain one regular SKILL.md and only the expected files");
  if (archive) {
    const license = join(installed, "LICENSE");
    assert((await lstat(license)).size === 1147 &&
      hash("sha256", await readFile(license)) === "e50040d3e65743d8190ef804b93462ebbc8759d954a616d8d5dc54b27e5f6f7c",
      "The license differs from the reviewed skill archive");
  }
  return { file: join(installed, "SKILL.md"), archive };
}

// A frozen sync can reuse a locally edited SKILL.md without comparing its bytes.
async function checkSyncedWorker(pin) {
  async function manifest(path) {
    const stat = await lstat(path);
    assert(stat.isFile() && stat.size < 4 * 1024 * 1024, "Expected a regular " + path + " under 4 MiB");
    const text = await readFile(path, "utf8");
    try { return JSON.parse(text); } catch { assert.fail("Invalid JSON in " + path); }
  }
  const source = "primitivesystemsdev/examples";
  const declared = (await manifest("package.json"))?.skills;
  assert(Array.isArray(declared) && declared.some(s => s?.source === source && s.ref === pin.ref &&
    Array.isArray(s.skills) && s.skills.length === 1 && s.skills[0] === implementation),
  "Expected the pinned worker declaration in package.json");
  const lock = await manifest("skills-lock.json");
  const row = lock?.skills?.[implementation];
  assert(lock?.version === 2 && row?.via === "." && row.sourceType === "github" && row.source === source &&
    row.ref === pin.ref && row.commit === pin.ref && row.skillPath === "skills/" + implementation + "/SKILL.md",
  "Expected the pinned worker source in skills-lock.json");

  const { file } = await skillFile(".", ".agents", implementation, "skills sync");
  assert((await lstat(file)).size <= pin.size, "Worker guide exceeds the reviewed size");
  const bytes = await readFile(file);
  assert(hash("sha256", bytes) === pin.source, "The synced worker guide differs from the reviewed file");
  // skills 1.12.2 hashes each path, byte length and body. This guide is a single LF file.
  const entry = Buffer.concat([Buffer.from("SKILL.md\0" + bytes.length + "\0"), bytes]);
  assert(hash("sha256", entry) === row.computedHash, "Worker content differs from skills-lock.json");
  console.log("Verified the synced worker guide at", file);
}

// Check the copy Copilot lists. A GitHub CLI install in .agents can be shadowed by .github.
async function checkCopilotWorker(pin, tagged) {
  const usage = "Pipe copilot skill list --json into this check from the project root";
  assert(!process.stdin.isTTY, usage);
  let text = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    text += chunk;
    assert(text.length <= 2_000_000, "Copilot skill list exceeds the input limit");
  }
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    assert.fail(usage); // Keep other skill names and local paths out of diagnostics.
  }
  assert(Array.isArray(rows), usage);
  const matches = rows.filter(row => row?.name === implementation);
  assert.equal(matches.length, 1, "Expected exactly one first-node-csv-worker in Copilot's list");
  const [row] = matches;
  assert(row.source === "project", "Copilot must list a project skill");
  assert(row.enabled === true, "Copilot lists the worker guide as disabled or missing its enabled flag");
  assert(typeof row.path === "string" && row.path, "Copilot did not report a skill path");

  // Read only fixed project paths, never a file supplied by stdin.
  const folder = [".github", ".agents"].find(root => {
    const dir = resolve(root, "skills", implementation);
    return resolve(row.path) === dir || resolve(row.path) === join(dir, "SKILL.md");
  });
  assert(folder, "Check which project and skill directory Copilot is using");
  const { file, archive } = await skillFile(".", folder, implementation, "Copilot CLI", folder === ".agents");
  assert((await lstat(file)).size <= pin.size, "Worker guide exceeds the reviewed size");
  const digest = hash("sha256", await readFile(file));
  // A release tag selects the exact automatic install, including GitHub's metadata.
  const installed = !archive && folder === ".agents" && digest === pin.installed;
  assert(installed || (!tagged && digest === pin.source),
    "Copilot lists a different worker guide in " + folder + "/skills. Review it before using it.");
  console.log("Copilot CLI lists the enabled, verified guide at", file);
}
