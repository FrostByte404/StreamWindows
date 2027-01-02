// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 1.3.4 - run Setup.cmd on Windows.
import { rmdirSync, rmSync, writeFileSync, mkdtempSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "streamWindows", "index.ts");
const relative = join("src", "userplugins", "streamWindows", "index.ts");
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const legacy030Hash = "0e36c04bf64a747bd14db2f1e592ea5130d6a5ea1c1392aa9868f1471494c3fb";
export const files = readFileSync(join(here, "plugin-files.txt"), "utf8").trim().split(/\r?\n/);
if (new Set(files).size !== files.length || !files.includes("index.ts") || !files.includes("native.ts")
    || files.some(file => !/^[A-Za-z][A-Za-z0-9_-]*\.(?:tsx?|css)$/.test(file))) throw Error("Invalid plugin file manifest.");

// The first v1.1.2 candidate (4c0cd96) predates launcher auto-hide.
const candidate112 = new Map([
    ["index.ts", "c672b032650ddbad9dcd71a5de3cbd95097ccba6031936f785d59f9d4647da51"],
    ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
    ["ui.tsx", "7ad5ba11e359551c8812fd64cfa6e037d17c049867d8117c5d6c5a56208ed83d"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["native.ts", "7776dcb8e50e3afdd29d6f4779f1c670f5ab9e4dedde3787d3a7bba213e49e97"],
    ["overlays.ts", "442581efbc7e8f3412661ec2d098715097223f596abdc5863ce344dc22e7c77f"],
    ["audio.ts", "06b3d3436198a8659473cdf69ccbfeea8f62e27c8ce5caae5223ccd39203c217"],
    ["windows.ts", "aa318c3404263c409ab1fa622e92846d4b8ddf8e6cc6a15c2851ce2a0201672d"],
    ["video.ts", "adbebef2acd781517bda4eb1aca47d904f061f53725dcfa450dc1510a13648ad"],
    ["profiles.ts", "a5da7498402a4f379b83a00b08b91b734125b46c1ef7b8bfb323e30ffe21b169"],
    ["runtime.ts", "630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts", "e10de83decb1881f691a590cc2cef73fe6382e5dec474550d1b6f2ee58b74597"],
    ["shortcuts.ts", "335be4d1b713fd6995b8945691013197594565fc4208cc4d5e6bde4e9b7db0e6"],
    ["displays.ts", "480acf44483bb8e2b3a37d32c870bcd033ec42569c0fc07320810d4948bf6b98"],
    ["fullscreen.ts", "271f3244fe452df48b4d29e31d4b492d7898ef4310ec7855631c10c2a5835e39"],
    ["diagnostics.ts", "1f5d239a11e60726faf8ee075242d503c582c79e42079e7fe3d64bd304d5fe38"],
    ["controller.ts", "1351932f9eb8ab224a5d1862ae5508a2de6ca42d99843a8c8e81d000950236a6"]
]);
// The published v1.1.2 changed only the manager since the first candidate.
const shipped112 = new Map(candidate112).set("ui.tsx", "7ba74996fa1a0c0c8d678883f26b4c1729cddb7e278c7b2cb7b81c03010aba8b");
// Exact plugin shipped in v1.1.3 (cdab809). Keep edited copies protected.
const shipped113 = new Map([
    ["index.ts", "e2d755d140ea17e2b8106ad1ea6523a1dae78229307aeaa839c7516d1b3b8504"],
    ["layout.ts", "df386ceba2230a127978ff575d5615f92e4a65d3d254fa1feaf22cbaa6d2b079"],
    ["ui.tsx", "013f64d7885206ec5b5e74d4950ea8e2ca968a6511b4c97ea0bafaba69a84a65"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["native.ts", "af18cd87daf7c214f7264be67e1d430a667a761aedc1baf4c2466aa2901e9a3e"],
    ["overlays.ts", "910f738145227d757ba9cdaefabd1684580cc3ad98c7acce046047059028b2fc"],
    ["audio.ts", "2bc773bc6700ffb73fc1006e3711636051b32710484311413ac7552223d9d3af"],
    ["windows.ts", "f5a27972615cb74f2622ced9c904a4fb1d8bd2aaee9aaa2041feb41ecc222b8e"],
    ["video.ts", "adbebef2acd781517bda4eb1aca47d904f061f53725dcfa450dc1510a13648ad"],
    ["profiles.ts", "b88d3d053cac42e72d037817daa5833a4c252b87a5cd7cdccb1b7fa2c26ce8d4"],
    ["runtime.ts", "630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts", "e10de83decb1881f691a590cc2cef73fe6382e5dec474550d1b6f2ee58b74597"],
    ["shortcuts.ts", "5448b06cbe188bb91a8bc903f374a1aabd5e14eddde6e227bc3d07394b76e5a6"],
    ["displays.ts", "480acf44483bb8e2b3a37d32c870bcd033ec42569c0fc07320810d4948bf6b98"],
    ["fullscreen.ts", "271f3244fe452df48b4d29e31d4b492d7898ef4310ec7855631c10c2a5835e39"],
    ["diagnostics.ts", "15f30d9652254a82beae140b29ba8ab6d5ede534af344ba2c84333cd213771d0"],
    ["controller.ts", "95f6d75184a00b9c15eb44d822a5a9f880cbd7c7d84a576cdc87af112acc7725"]
]);
// v1.1.4 (99a1d1e) predates the native fullscreen observer fix.
const shipped114 = new Map([
    ...shipped113,
    ["index.ts", "7540865ddc0064844add92993351ed65607d39c6360728a5b86b8b28e49ec862"],
    ["ui.tsx", "3861d97c2f513d4925924a378331c7ff73753e4eeccbbba0c543cd3b7fd19b7c"],
    ["native.ts", "977e6ee28239a82e34c16228944a34ccdd1a346b385e91146d7621a1ee26b6e0"],
    ["diagnostics.ts", "42c81e5ed3341e9adac4776cdd2801f0f76694373815a4a20fa7504efc9eb128"]
]);
// v1.1.5 (4ee7481) before the manager and launcher redesign.
const shipped115 = new Map([
    ...shipped114,
    ["diagnostics.ts", "64260dc1fb05ccd053870570a9616529cedaa9cf2bba0db898f513e947c1daf3"],
    ["index.ts", "e3acc5e891785bd09eb2783e327acbabcd493f18f27e10beacaebd8174bd695d"],
    ["native.ts", "1e5e5249acdd76783f0b81600f39758292c8ae45cc479c3d1a83b3e9c15c5f0c"],
    ["ui.tsx", "baa6e08d4f14228c311841550c6c0ce5c07ae5280889b7ca00b21476682ba67f"]
]);
// Published v1.2.0 (3a6c88a), before the layout editor and window card fixes.
const shipped120 = new Map([
    ...shipped115,
    ["index.ts", "9eeccb820ba86173009d044a9c4fdcb3556fa9b4de83902a9e310f39e8975f67"],
    ["ui.tsx", "2537540623906abfa92c8b669b6e0c60ecd965931c4952e222516b25b4609c1a"],
    ["style.css", "beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts", "d3fd179493be4b9ac5c1c5072303b3af971dfecd25bce13042b8152e35c1be71"],
    ["audio.ts", "59cda8788f4fea17d075e524a1766e460fca8262d48c115414d50a722f35daab"],
    ["windows.ts", "07cc288290268df18bff664473242d1de4209f8ebe4a242e74c893b9739597fc"],
    ["displays.ts", "b6e4ff21eaf106d2f167398c20767f667a47c39fb9631611fbfe66d82391d193"],
    ["diagnostics.ts", "aaa3f3cec0304006ea4b41b426ce33766da096348cccbe46dd7ba4aeee9eb17e"],
    ["controller.ts", "e43f068c3bfbdb5aae5007901c9150124e803c88e6d03f4d4b4e863cb843109a"]
]);
// Published v1.2.1 (615732c), before verified saved layout placement.
const shipped121 = new Map([
    ...shipped120,
    ["index.ts", "fef6da09b3046db52a08705901cec825cec1c42ddcdca36c25c40f6cf23ded76"],
    ["ui.tsx", "472b719afa8de6bd249f0c42bdc5468ea53740f60a1f21cb091331c79e37c1a0"],
    ["native.ts", "33d85b113e49ee500523efc8743d8424fbf3552959a5902c49756eb6f02f9cd3"],
    ["displays.ts", "613b23d4f3af5d84e53207f767157168faddaf9db8e7f72dd7fd1337c23129cd"],
    ["diagnostics.ts", "a73ed3eba6c0c23702149c0837355869efdf1cac6704e3280041da24a5781e07"],
    ["controller.ts", "25ae3dc12586972631cf4556e82f8a61c5bad7795f856b3ae262346c1dff1f0e"]
]);
// Published v1.2.2 (2596aeb), before delayed frame and pin verification.
const shipped122 = new Map([
    ...shipped121,
    ["controller.ts", "cb73a6430c92a1ec390c39625285a88fe65ec9da4b096a444114f4c3822cee69"],
    ["diagnostics.ts", "0a19671999df045a105e30cfb12810120ea78ff3f197445c581e25ceb1ac4667"],
    ["displays.ts", "2b3b14190c0221a78769d6b5a6e6b2969f28e856ab6a1a2dfd4b0417e3a50b96"],
    ["index.ts", "f8a5fa5e595a8c739a947b99a19cf3e43a85e07b648f009d67522c9dddd8ae12"],
    ["native.ts", "4a900f1fc489d8345a04542b1b88a9ba1c5692882cb3154120f3b749897527a0"],
    ["ui.tsx", "6c1559c20346d8168a8ff18ebd491b76fccfa1b7aa9c9336688e3faef6611ef2"],
    ["windowState.ts", "a551d666cbec63d586019bff657f7939c639d68ca6c23e812a2cd09200827463"],
    ["windows.ts", "dc9cac5be15de2ed79256afbf70d09d3d2457557fca875f452bf812ed6494846"]
]);
// Published v1.2.3 (ef493a7), before native bounds and mixed-DPI verification.
const shipped123 = new Map([
    ...shipped122,
    ["controller.ts", "610921cb113998c67025f7e4bcfa04c57ad6da3ff4b57360cc4ac440b02dd71c"],
    ["diagnostics.ts", "93daec5ef6abb7d43ada34f0bc14f2b53e197af4be1d7a76679e1ab882184733"],
    ["displays.ts", "c57aa7efe26abe1898a5577518fdbeb81ea9ee270c7bbcb53b1575514c7f6475"],
    ["index.ts", "c75305aeaf7f2d5235a48e34b43741108bb3ad26102afa6ec8294c3cbb2009e5"],
    ["native.ts", "25a08bb335498df9e487dcd20e73bdc317b0f07bcfe562f08f9ee7233237abaf"],
    ["ui.tsx", "283be7fc60c0fc0806646f5e2c38b429215dbed4b62ddf175aa40301d7512ce3"],
    ["windowState.ts", "dfb83b4dabf0fb60ec93e329a0c5ca9b3754c33399b29ae350f2ec5f6538de26"],
    ["windows.ts", "9f9e6d96d65444541fab47cd207e5556dbccfa9a46bd0daf3915f963d0c8b5d2"]
]);
// Published v1.2.4 (cc42d74), before the late-shrink and layout feedback fixes.
const shipped124 = new Map([
    ...shipped123,
    ["controller.ts", "9aa0196be37f8e895c2bac936f7440b9402b947135470a29de3459a7ffb6379b"],
    ["diagnostics.ts", "30f5f412f24a1717e6dae6e7196673f4f5c3ddfb25e524b1faa94c0358aa666b"],
    ["displays.ts", "f575ec312a20c74de4c7c7c6d9ccdf5fcafe63e3d650032c1776c0a95d1b658f"],
    ["fullscreen.ts", "6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["index.ts", "e58cad296851b750754306ed836e6ff43d71d3da4e132977a52e324fffb6b2d7"],
    ["layout.ts", "4614b390202ee017e1de5c73f1120d15414382e778bc0205cbad4ba311b0413c"],
    ["native.ts", "f79bb258e4298dc8b19ccbc054881daf3faf7383a2191131b93ceb4df5032d11"],
    ["profiles.ts", "225577c48693a5321bc28ebb4170eade48439874a97976df1e6d7c798bdbe10c"],
    ["shortcuts.ts", "448c2d73366698d1bdb99dcb4c9da1658f587f5192b753c9501157797331e371"],
    ["ui.tsx", "87af0b9c7146402684089e4aa1580e1f191ea22c1c2ea7b3828a164ffa6574ff"],
    ["windowState.ts", "4708cb67560d4250329338ef3f82f53b8d0025d0800a4f951025660a49cd103f"],
    ["windows.ts", "0a772b65d3160d5b543e0c3e3ac4b1200f33cd629417ca203f04b603b78e4f46"]
]);
// Published v1.2.5 (d676827), before the Electron 44 placement fixes.
const shipped125 = new Map([
    ...shipped124,
    ["index.ts", "db713060efab30200ad7024e3e7d7b59d694e795e3fc52fddc4636c5af37678f"],
    ["ui.tsx", "c7d25e54ecb104141bd1c1d282565bcf3988cdd77b3bdf33707e3ff35f88f53a"],
    ["native.ts", "5e894b4047abd04ed758930021cb68b48091026cca8eb3ed314d2402359c630b"],
    ["displays.ts", "465949fb2752377f9c5b51d00ab259e602f38e78728c5ac6289c0cef3f9172cb"],
    ["diagnostics.ts", "96cfa931437bc3ad31304680c103b594f98dfb1d32d9b90b80b1cab7b448dd3e"],
    ["controller.ts", "656e009ffdaa8f59f5cc1b1974113604bd606036c994b531405389037bbbbfd9"]
]);
// Published v1.2.6 (d8c59a5), before the initial grid and template fixes.
const shipped126 = new Map([
    ...shipped125,
    ["controller.ts", "80d58ad310cd771f89efd2a3658bfc2abe0eb395444950de088a114cda659b2b"],
    ["diagnostics.ts", "ee2d256b1e82949a43b6f707b4d0774d637a5f84d150323ce9ee4f1e4649fb2e"],
    ["displays.ts", "cb5ce24f9a8d33029835525e9c7643f582a182236a91f2abaefc40376ec235d3"],
    ["index.ts", "4854ada62d39ca1d159b627607a7a881ba10dbd76acf0f1b8e97bd1b730612c6"],
    ["native.ts", "e79ce76e432b2a287044c78798be1818265995c77cf590b14550fc5cd78451f3"],
    ["ui.tsx", "c42b8e61695518fda1325aec6534afe3f07002fd4ae0fa7e62cc2e3e9ade5e7e"],
    ["windowState.ts", "a501b2175bcfdd1995a202b490ba444505dbeb81d640c06cdc8b4ed1fd801c30"],
    ["windows.ts", "c70387de9b0d95055e60d815dbf808a3cea8d61269c9417ee32f39d31c87d635"]
]);
// Published v1.2.7 (28fbc10), before the delayed tiling and display scaling fixes.
const shipped127 = new Map([
    ...shipped126,
    ["controller.ts", "48ea96122b1f2a9819ed209df810261a740adc6a5028c25b59163a93be0a631f"],
    ["diagnostics.ts", "b2f294d9b9a564832107b3bc33ba7e5d91dddcf2225d3915ee3ee8b20011027b"],
    ["displays.ts", "8e0e38cc4edf50b9ca94178dcfc61e2512b83edbe53a7ade08046fc538ece03c"],
    ["index.ts", "541678673bcc060950a0dc7d3dfad1541b0f0d4db4b2814af80f4dca8fef4a1d"],
    ["layout.ts", "5251115221cd99bc9e37259f179341732ccfcd3deaf39d9160ba5e916edb45e0"],
    ["native.ts", "c557a3043740732802c7ac2578c91045005fab9e8f7ae75462533b062293253d"],
    ["ui.tsx", "3a427af66e7c10c76a07aebd237f8e868d1a315863b25afcdce12f8d26c54520"],
    ["windowState.ts", "99b92b208bf9f5222bf2f472abb5575b500e8b5b6b18d60e1cd12d02a7ea7e6b"],
    ["windows.ts", "6143c269f9f8f4852f39209d04bb314dd0074a0938da218421c5d622a6dbf891"]
]);
const shipped128 = new Map([
    ["index.ts","d1dd0f23cc3820b0e2caa133ed5f6f8dfae808da94b027b63c7c76f3cbeaaf43"],
    ["layout.ts","b89b7042b17072bb2b8967ce233ebc10ef9a58d6e0c09cdf82425fd951cb9f2a"],
    ["ui.tsx","d39d05f60220df05546a935072d654f8a45e1f72dc1340550df60313048c721b"],
    ["style.css","beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts","508c6f8ad9858eab8cefbac2f347ac1cefa35ee6c43057674d8439c85ad6a73a"],
    ["overlays.ts","910f738145227d757ba9cdaefabd1684580cc3ad98c7acce046047059028b2fc"],
    ["audio.ts","59cda8788f4fea17d075e524a1766e460fca8262d48c115414d50a722f35daab"],
    ["windows.ts","4b89322a1fa4a8fcf4523316f0020e5ed9f8dcdba0090ac1753ec3d0d593518a"],
    ["video.ts","adbebef2acd781517bda4eb1aca47d904f061f53725dcfa450dc1510a13648ad"],
    ["profiles.ts","225577c48693a5321bc28ebb4170eade48439874a97976df1e6d7c798bdbe10c"],
    ["runtime.ts","630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts","99b92b208bf9f5222bf2f472abb5575b500e8b5b6b18d60e1cd12d02a7ea7e6b"],
    ["shortcuts.ts","448c2d73366698d1bdb99dcb4c9da1658f587f5192b753c9501157797331e371"],
    ["displays.ts","803a8756da819538f0a0c10ee72c357beebe479c468e9461cef3ee545941d7cd"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","51b56cc87988b282a577a39a044a6356015e4e2288f595b0b755d1f672707c78"],
    ["controller.ts","820dd5f94bf611e2bf602b43297cbed57c7b6cae8e36166322f167ff470436cc"]
]);
const shipped129 = new Map([
    ["index.ts","06d6e1366c8a8c937eeb2896bd58db9cdbef4a8a54dee8ca5e3ac95fa1366a7e"],
    ["layout.ts","132ce899cb06214f8660b00a1206149f7a0921fe5fe7b8ab6fb8d3b8887fbd73"],
    ["ui.tsx","626f2890aa78e29f53f7c56622c8757909ba788a9927bedf6c653410f382c527"],
    ["style.css","beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts","83012aca0bb2f25d16d0c96169d1cc4dbfb63a01f66050db41c5efcdcb243b89"],
    ["overlays.ts","910f738145227d757ba9cdaefabd1684580cc3ad98c7acce046047059028b2fc"],
    ["audio.ts","59cda8788f4fea17d075e524a1766e460fca8262d48c115414d50a722f35daab"],
    ["windows.ts","b66d5d1b2379450faa92965717d518d7c32948fde7a8a5d1d550b06536dd9076"],
    ["video.ts","adbebef2acd781517bda4eb1aca47d904f061f53725dcfa450dc1510a13648ad"],
    ["profiles.ts","f602e501958046c9e9cbb5df9fab1e4cbb4e332a75f71d740d7f1be08d4841c9"],
    ["runtime.ts","630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts","af0fc1919d9b6050bc6487623e4dff8cc6b67510bc2ff36c881bbc40d0fb61fe"],
    ["shortcuts.ts","448c2d73366698d1bdb99dcb4c9da1658f587f5192b753c9501157797331e371"],
    ["displays.ts","1a3dde6d5a051bc31f17e72ca30ad413aa966d7d839730460c7313491ffb1a0e"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","f159a29dbc637f0d7e1af11454088f91cd0868bdddbd664cfcd0728557fe83d7"],
    ["controller.ts","dbb47d5125b579275c597443692a69b28da7a2cd498b176db258a25859a0d169"]
]);
const shipped1210 = new Map([
    ["index.ts","bdb0b52ebcb837080bc1e8419a1f3ee8d8766acfc41b42af9f6cca9ccd875c1b"],
    ["layout.ts","68f9fcce9b69db0382c498c19af7a8e78b53696f9de856ad630f878dcf8556b0"],
    ["ui.tsx","bc67063291a0157fffd845d65098693fec6e9c019a7800b0e158cc645622e2b9"],
    ["style.css","beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts","c52436e90c1169bce13c3633e38e608f03b4aad35a31b26e50cd06ff9b20773b"],
    ["overlays.ts","65454bf38e87ba384b63e3b35ca5a1ea2ffd4421355ceb41807f954dcd58432e"],
    ["audio.ts","59cda8788f4fea17d075e524a1766e460fca8262d48c115414d50a722f35daab"],
    ["windows.ts","05da2d958b7227e4f63fb724108158db5805a1c59d994960aabfd011b1098bab"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","f602e501958046c9e9cbb5df9fab1e4cbb4e332a75f71d740d7f1be08d4841c9"],
    ["runtime.ts","630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts","d849e69fcda674be0fd12da1c57ab515e4462225a6d5ebac9316fe18601886d9"],
    ["shortcuts.ts","448c2d73366698d1bdb99dcb4c9da1658f587f5192b753c9501157797331e371"],
    ["displays.ts","9f2a248c666e39178c23cba7256f2719aba8e5d03859ff90aabaf341f152a0e0"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","fa6a57883e39e75e3c27411c2929ff8580294b670e1e232e8995bf2d978e4dad"],
    ["controller.ts","b23eaf087260f1d4ab29737594fccf86fd745cf35bd7a49e4eefc78ab338eece"]
]);
const shipped1211 = new Map([
    ["index.ts","f54f7dc258f289c759172affeaa725fd0e3df4d90e229212bbd149d079a086cd"],
    ["layout.ts","68f9fcce9b69db0382c498c19af7a8e78b53696f9de856ad630f878dcf8556b0"],
    ["ui.tsx","48097d003408d885d59688d15acf38470cd777ef5a89a07762dc0aff474f6d90"],
    ["style.css","beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts","c7c7475a8d999830aadcefd4a04fc1546843892366ce394a822ec792a36926c2"],
    ["overlays.ts","65454bf38e87ba384b63e3b35ca5a1ea2ffd4421355ceb41807f954dcd58432e"],
    ["audio.ts","59cda8788f4fea17d075e524a1766e460fca8262d48c115414d50a722f35daab"],
    ["windows.ts","8f4591a13fa49f330e394c3c6bad82aaa71b886d2385636d22478b33cb0c177d"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","f602e501958046c9e9cbb5df9fab1e4cbb4e332a75f71d740d7f1be08d4841c9"],
    ["runtime.ts","630fc56b81e17152c9cf2eeda697946c1163146590d899e54d916e5019018913"],
    ["windowState.ts","ecde536e7a9c928689d3d2d2c6c454a0040d9ed067b138b51e5f0162ba73106c"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","a98277bb49a11b3047789ba6d582ada4db219507f0cbabf12ab1c59a4776431c"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","60b710a29fed03848ab171530ab9ad2d898567c669e189bb009604a4cc428cc3"],
    ["controller.ts","b5a02577ad0919fe86ed2a8bd5045b563a3d3c2448390fadedcc544914fc8454"]
]);
const shipped1212 = new Map([
    ["index.ts","e6a84cf087f8796a4a1857326df62c3a26107d4ee478ca483811a8b689de352d"],
    ["layout.ts","68f9fcce9b69db0382c498c19af7a8e78b53696f9de856ad630f878dcf8556b0"],
    ["ui.tsx","7857d10b80345525e24993398701dee2b9cfb1838b090361aa6b4fc1d1e5e3b3"],
    ["style.css","beb2e3629b3087c9242e72ef21e90361923028ddeeaf75bb4e738d77c216b389"],
    ["native.ts","f612fb322536979df1fa7035a2a68bad671543b33b197fab161ef26169fc55dc"],
    ["overlays.ts","349980dd4785e17b38e2137a0b7922066b392316467f3a02a81f1cfaba924456"],
    ["audio.ts","cf808659daada0b38b9204317e479829460e4bbec7ea9e39a7012f3e1ad2bede"],
    ["windows.ts","75c9db67ab133c75f94a0053e53d7adb530a3a093369d49aab569d34443983e6"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","840b40dab60f108c30ef8468bc2142a84e65f843003b62e2cfba4130f2334754"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","7e6c0ac99a62624f1f398607621923e2d6b456cb48aa2da7210d96fbf7ae2448"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","f3621bf0bedde9308b778b478a67570eb10eecc7429691c3d67a32bb9454d969"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","44e385ca0487429fe40ccf22c6d2e702ea08e4bec8cdf08d7f7c67b5801f89c3"],
    ["controller.ts","0527ad610381cc3f3ddc59c2113b723c25f11dfa71bf6da15a8c6b605d233ce5"]
]);
const shipped130 = new Map([
    ["index.ts","77edfded33f3823f22e6277048f6d295b0ef2f322657a0e6efe64e33400a79c9"],
    ["layout.ts","a3bb1aad38e449f69a04913ff50dcf1c9c0cadaf5df054b8f1cc7eaee8b7abe2"],
    ["ui.tsx","d57c63956215fe0dbc41cf4b419a933d5d94e2e4316231f6fde9295cb82de4e3"],
    ["style.css","0379c6d5e2e8ad53de30bc34986d7f4b9c41baf4b81e90b69694a12f7444dca8"],
    ["native.ts","52159234453c51d60f54478f83102a808b573f441e33775b8f6fd6b726bee25a"],
    ["overlays.ts","349980dd4785e17b38e2137a0b7922066b392316467f3a02a81f1cfaba924456"],
    ["audio.ts","cf808659daada0b38b9204317e479829460e4bbec7ea9e39a7012f3e1ad2bede"],
    ["windows.ts","ff885e91a55fb4a302bc64096ea33b6473e58319f05ae02323760bd179a84f3a"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","840b40dab60f108c30ef8468bc2142a84e65f843003b62e2cfba4130f2334754"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","2c0d6a4f3028a82e37b289b73da3fabe159bf9e294482382985f61dfc2d6152f"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","e60959fa16c738d9f3c74747077e86a6b322efe34b60a5d84902ab18abbb363d"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","bd482e44975d033ddbe58a63d6cbe1a6d7771bc0327767ff3844a0d87949e5dd"],
    ["controller.ts","2708c2cc3710653c7946cde0ad9785a4ce1126c88ec281b6eefa7584d5e2b70e"]
]);
// The first local v1.3.1-rc1 installer (8c904dc) was used before the menu and
// edge fixes. Accept that exact file set, including the unchanged v1.3.0 files.
const candidate131 = new Map([
    ...shipped130,
    ["controller.ts","0ec6b1eb22ced68d49b11f90daca2ddf67862912216fe43787dab5758ea41767"],
    ["diagnostics.ts","aded88d0ac98d87d23eb4b41b865a39c2cf65727f06612f860195ff2add672e1"],
    ["index.ts","2d8d1580781881850e6c0fd2c15d3b36963d4164c77a21acd0ec4067fc57bce0"],
    ["native.ts","fd256d511af793085781c86687cbc8725edb96ea068ae44c3ef0f59f69bd7cf6"],
    ["style.css","4d9b236ffd65dd7b3ef075dc0e553f08973ca025fadd74f8a846277654f3a174"],
    ["ui.tsx","995e309230bb99a45af4048223b1aaec4d15578bd499517fd2bd24da4a2e6791"],
    ["windowState.ts","a3a679fec853fb0a1d932c06057fbb31995400ab280664f36b38aa404745ee9c"]
]);
// The menu build (dfa94bd) predates the idle map and Settings panel.
// Keep its exact helper and renderer hashes together for in-place upgrades.
const menu131 = new Map([
    ...candidate131,
    ["displays.ts","7b730258d251b783d1089d96d90f8612d07df28fc978182193961eadc8c01a70"],
    ["native.ts","310fb4b5f0cc52e391c05d337d80c5d5b251b03bca8d9c7eb1a9b0f39fdcc049"],
    ["style.css","ae60f75410b8c070d6005089cf69b12faf21fbc67b14bb4a9c395fadbf45e866"],
    ["ui.tsx","bed909a2cbf970c8369e582941a424e35f6aaf74cfa91192637273e24b0b884c"],
    ["windowState.ts","3e95d3d520eb67721ee9f80f7fc9167d1b97c1cdd37e82904114fc2d595ddbb7"]
]);
// The Studio build (596ecc2) introduced the idle map, before the Layouts header lock.
const studio131 = new Map([
    ...menu131,
    ["controller.ts","2c8034bbd71fab5e29288c7ef4dfaf62512cd2c5b484b7f6cff7a7cc18a3c5bf"],
    ["style.css","fee9d9ffb7429f234948743b0a78dd31817c389fc3b12ba57a7a84d3c0cebd2f"],
    ["ui.tsx","44b4c71a69b98ad9fff459c846b135d562c0dc643ed6746da53126b637e25bc4"]
]);
// The saved layout previews in f36fc2e still used a separate Layouts panel.
const layouts131 = new Map([
    ...studio131,
    ["style.css","1eb1a33328c2842fbd371f2605cbc8d8401174051fdcfec659c82f3118e1da06"],
    ["ui.tsx","8c22a04a9e7f1b0bbf3b11470e4e1f42c638f99fe00d6f89d2d5f18badaca588"]
]);
// The first inline Layouts tab (53f8648), before the smaller previews and motion.
const tabs131 = new Map([
    ...layouts131,
    ["style.css","ceb8559b6ab757ed108c25718f8e82e5fadb004a6dc5a81fcc0b071764ec55ee"],
    ["ui.tsx","6c12ca65aae368434f685d3e5d747dfbd0bced15d28fc28af0647b1e21bf9476"]
]);
// Animated main tabs (c3b96e3), before the Settings transition.
const motion131 = new Map([
    ...tabs131,
    ["controller.ts","65eae53f9c1a4d8a7946bccb8bb8edb6ef68b435d0f5662ede9428f3eb660abd"],
    ["style.css","83a9a5eec44d6ae9c422bdba0bfa947b92cfa79502e794898399ac6fee91c01c"],
    ["ui.tsx","2ef7cff03d8b1ae1aacafaa952a5952ebb6914792c8bebe2225189aa1e35e106"]
]);
// Animated Settings in f41aa22, before the revised video controls.
const settings131 = new Map([
    ...motion131,
    ["style.css","f208de983703ddbc0221ce918fe87c8d94b2e1099fbea966847e4a397df0f781"],
    ["ui.tsx","5bb6da4698ed67b1fadf664fc0760f31da05c73f6a8d70ef2b84a217a636f29f"]
]);
// Refined call controls in 9ad27a9, before faster previews and edge hover.
const controls131 = new Map([
    ...settings131,
    ["style.css","a1a23759318d9803de0e6c0228bb84c2f9c1db85ceb09563dcb4182574633d7b"],
    ["ui.tsx","403a421ad34bc95cfe47d774b1038cc07b4ad8a16b79b2cc299df09082a8a2c5"],
    ["windows.ts","4ddf5d2a3af1c1b3278dbd208199b1d7aeed455a5bbeef4d6ef4619041d6cedf"]
]);
// The 30 FPS preview in e739f55 predates the windowed control strip.
const previews131 = new Map([
    ...controls131,
    ["ui.tsx","0b4db5d673a3ca36684aecd9a1de14f710d6c660db6aca6ef339696e3c88dd82"]
]);
// The control strip build (bc3ea20) predates the mixed-DPI split correction.
const strip131 = new Map([
    ...previews131,
    ["index.ts","e2ccfb1bb61bd6d1caf723573d6bd4d2e5fb8f83286f4971d0edb8ae66ec60e6"],
    ["ui.tsx","20e3b3e51b99be4133037f38633f20a966627d579d8472cdb1271cf9899e54a6"],
    ["native.ts","9bc281b3d4cedfcc37f7fd34532bc657f66c9f44a43a7ce54cbcde27099266f6"],
    ["overlays.ts","5a5865f3214121d5d942df425a5c3f7e037f3f88bd1a51096ce3ec7e9bdc01b1"],
    ["audio.ts","339cc95896ecc7d9445a5876e798f0980a9b0b80684d440f996341b90745849a"],
    ["windows.ts","393a3762d05e68697f9b069029d5193108b517aa31803c7ec934436eec6a7622"],
    ["profiles.ts","cab6b989fe8396abe1e2d02a61983d60cdd4e24a05da40a3dfa74f7066a51efc"],
    ["windowState.ts","c9d3adaf3e2790a40f566ec20da764cab5f4140540863267ca0072800f08675b"],
    ["displays.ts","5270acf386904fcee4e57081dc07b267d35f64b5a9e4efcc122ec91122d59069"],
    ["controller.ts","43c8950b6cb70ae9a7b86c982001737b5028c002c45a8e778617a2a1b8da4db7"]
]);
const shipped131 = new Map([
    ["index.ts","e2ccfb1bb61bd6d1caf723573d6bd4d2e5fb8f83286f4971d0edb8ae66ec60e6"],
    ["layout.ts","a3bb1aad38e449f69a04913ff50dcf1c9c0cadaf5df054b8f1cc7eaee8b7abe2"],
    ["ui.tsx","20e3b3e51b99be4133037f38633f20a966627d579d8472cdb1271cf9899e54a6"],
    ["style.css","a1a23759318d9803de0e6c0228bb84c2f9c1db85ceb09563dcb4182574633d7b"],
    ["native.ts","4bec9b8e48142abd6d315c7d751ebadc9d49d411a727c525a7819e80683e7960"],
    ["overlays.ts","5a5865f3214121d5d942df425a5c3f7e037f3f88bd1a51096ce3ec7e9bdc01b1"],
    ["audio.ts","339cc95896ecc7d9445a5876e798f0980a9b0b80684d440f996341b90745849a"],
    ["windows.ts","393a3762d05e68697f9b069029d5193108b517aa31803c7ec934436eec6a7622"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","cab6b989fe8396abe1e2d02a61983d60cdd4e24a05da40a3dfa74f7066a51efc"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","c9d3adaf3e2790a40f566ec20da764cab5f4140540863267ca0072800f08675b"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","5270acf386904fcee4e57081dc07b267d35f64b5a9e4efcc122ec91122d59069"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","6a5036633290ed6947639c798af84d51fbc4e4e7864ccfb8f1981ccdbd777f09"],
    ["controller.ts","43c8950b6cb70ae9a7b86c982001737b5028c002c45a8e778617a2a1b8da4db7"]
]);
// The e19d6e0 candidate predates boosted stream volume support.
const candidate132 = new Map([
    ...shipped131,
    ["index.ts","5e6d00e9a9ad40479fe1cb10bd99224fce2c3b6b844248babd233e2c851585dd"],
    ["ui.tsx","dbc3530136d794086719a4f9b17b0f93c05205e2092f9b0246de75c98c8f61d2"],
    ["native.ts","4f327b5779bd4ae029387647b1ec6b12b312835df858d55e235e4266cbb9e7d6"],
    ["displays.ts","8544e77f5edcfb39c23d3f1d6712ad1da51781f35b9da8b20907dc057c2452b1"],
    ["diagnostics.ts","7fd074a2c39d262d6380570a5c6d4425218448049e5d168f916effdee7ec05d6"]
]);
const shipped132 = new Map([
    ["index.ts","5e6d00e9a9ad40479fe1cb10bd99224fce2c3b6b844248babd233e2c851585dd"],
    ["layout.ts","a3bb1aad38e449f69a04913ff50dcf1c9c0cadaf5df054b8f1cc7eaee8b7abe2"],
    ["ui.tsx","aca5ecd44293bea59253abf8d1d69443c45dfe32818aeacc1d2837f1eb238b9b"],
    ["style.css","eed30baa88507b2462f01ab723cece8f7adaa5c16c60e7c128a51f731a1d9db9"],
    ["native.ts","e64a26bfe032cacbe11551e9e91d3897a9756140380ad4f213550e847c58032c"],
    ["overlays.ts","5a2a955f0f76ecfec4a5577b31b276dc8e6f7910f6ca3a49a1583b36cf69ad46"],
    ["audio.ts","230b00bc743bfd4ee3c53f8cb3dba7537a04549c56cb1cf6d69e04013d9628ad"],
    ["windows.ts","393a3762d05e68697f9b069029d5193108b517aa31803c7ec934436eec6a7622"],
    ["video.ts","1323cb8f7abcb84f8c9627fa04990e9de8592699b44340212235821cf4c24904"],
    ["profiles.ts","89be91589074e9f1c559fa88fe70450a6c41fb11acb84e7136804cb3bdefc7af"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","c9d3adaf3e2790a40f566ec20da764cab5f4140540863267ca0072800f08675b"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","8544e77f5edcfb39c23d3f1d6712ad1da51781f35b9da8b20907dc057c2452b1"],
    ["fullscreen.ts","6af3a21e072a97a3b8c156a594f3e02237e0fc4809b71661d30721d4b25535d8"],
    ["diagnostics.ts","00e5e9e1f8fa03e8800e5bdec8cae68473207484bd3fb7e29977bde0f9484f65"],
    ["controller.ts","43c8950b6cb70ae9a7b86c982001737b5028c002c45a8e778617a2a1b8da4db7"]
]);
// 329d168 predates the Solo and popout reopening fixes.
const candidate133 = new Map([
    ["index.ts","56cfde33db78199897783e1b6f9c4958a4885dc9df9ea042d4e67c0af2c7d2cd"],
    ["layout.ts","66f343636d37dd70a74b9a1eda857fb23905b71172a542af363c6e8d22e54d43"],
    ["ui.tsx","d10661e22e5c808b172497e594d73bec0d50ed8d1f1a3a5bbc53beb597c2603d"],
    ["style.css","414252dd0334524556d71f7516681b770b1c0cea81e55a1e2e093bec65eb277a"],
    ["native.ts","31d792f807c2a34f534edee8711fa3bbe1b3eee21e28124ec2911bd450924142"],
    ["overlays.ts","82bbb0f2588bdacd0c6bf849730ca96fc9adee9eb38c02db4f3b12fa24e6dae8"],
    ["audio.ts","eda348e44e2772db320726e4470a13391e53f547f22ee972cb117dfe09612fcd"],
    ["windows.ts","dc16a4bbc516dc9b7ef0604b96bb140ee9ecfaf82dc7755df68e82ead930f5f8"],
    ["video.ts","d62902bb573d812ab9dc07df4d50ea5df201c2610393e533523af7b35e26a0a9"],
    ["profiles.ts","44a9ed06220147100dfd7ac6218371a2421178789fb613a85eea104ac794f60d"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","3ce7f301e45243ed451f030c35bec54c5454c5bd7ac95091f2965b4bc76a40bf"],
    ["shortcuts.ts","67d102392f057991f1bdb3efde658c2a7c7221abcb6a17fdc645c73a5f6bb531"],
    ["displays.ts","5af022df5d0d0b092d0949de9c9f1c7447796b14c92877b1a80ea115c3524891"],
    ["fullscreen.ts","0be069fb84f4a659d542310dfa27242e0fea33386c09d8a6252887d1ecd42827"],
    ["diagnostics.ts","351c220c48754a2b49e3817ccc5f1dbfe207680a49f68e0a9124f23dd0162598"],
    ["controller.ts","14c3706201b4962d61af264d20502523fb14e1eac3c511a4e2d282e4fc195c0f"]
]);
// b4a6cb5 used the second v1.3.3 marker pair. The other files match 329d168.
const candidate133b = new Map(candidate133)
    .set("native.ts", "ff0f1236a3726ca0673716d569fb73f3b62be767f695371893009abe324d94a3")
    .set("audio.ts", "4be5e5d893e0f6b37041c301dd09161e506433ee8145618a4dfe648c1964a86a")
    .set("windows.ts", "cac84361b5af379d8d10b36976d798245859e6137dec27211611330edf0cd9fb")
    .set("windowState.ts", "932756c8168eba69a9f5c4984c3642ad60cc1d678f63f5be14534751c7db6db7")
    .set("displays.ts", "a5ca1324fe9304b0e3681f0cccef412bbbfc439100f73130adc846b46ad4baca")
    .set("diagnostics.ts", "55f40bd772a1c34ee73a17d938e7ac611ac7e2411994ec5a108db65a31524079");
// d0c3bd0 changed Solo, popout placement and both build markers.
const candidate133c = new Map(candidate133b)
    .set("native.ts", "987871c6ad682a60a59e0767befe01ee84d6ccc8969de7938ed3e20fab34a819")
    .set("audio.ts", "671563287f8e31c9568926c85b20e948ece935dbdd42331651d5c5dd269fdaf5")
    .set("windows.ts", "eea84f7c7aa34d422be5fc258528d0f9383a34c1d9949d44e3d014d8487a1965")
    .set("diagnostics.ts", "93cd0e0f2af55abb56c90bf9a40277383cc421007076367a622fe729d3e509e7");
// da8deba changed remembered split restoration and both build markers.
const candidate133d = new Map(candidate133c)
    .set("native.ts", "429f69239186adf3517db0baa1aa2351992d633e0e1c2a28c829d3c5d3c48f5e")
    .set("windows.ts", "f2db857fa2df74db41f1f928d6005222e5409154b68a2259feed79f0267e0239")
    .set("diagnostics.ts", "43488341095398c95a05a648c61a4052c1765393f4203d1105d7be9bc1f3ebc2");
// 4e193f2 changed split restoration, event handling and both build markers.
const candidate133e = new Map(candidate133d)
    .set("audio.ts", "013c43789e26f4e6ba1ace824b671d4fd4ef1a4f42085d4d44e2979c5343dfad")
    .set("diagnostics.ts", "db2c5fef5188cefd8ac9de129c7b0e525d98364a4c9227e1779252c0976b8cf0")
    .set("fullscreen.ts", "929961594285148cbfaad2cb444daca86d0634bd1951596280dfbe43dd3ee74c")
    .set("native.ts", "2445b68d6050769b43c08e342dd97417c4f76d24e4cb39b29f39634931b355d8")
    .set("overlays.ts", "55a191c40813bf6ad8ed8d62c286dcb552c410cd415418407b9e865a9e7f412a")
    .set("shortcuts.ts", "05f4e852c06cfecd36bbc6402b7f000d7938b3c6983b86d9897d00d538129661")
    .set("windows.ts", "f065e28ae8e082c2b89ba48b9b5e64c18b334ad86d669b2489949921a7bd4a0c");
const shipped133 = new Map([
    ["index.ts","56cfde33db78199897783e1b6f9c4958a4885dc9df9ea042d4e67c0af2c7d2cd"],
    ["layout.ts","66f343636d37dd70a74b9a1eda857fb23905b71172a542af363c6e8d22e54d43"],
    ["ui.tsx","f0b0a261254271ac972ba4ec44c730e8a383c1a5ccebcffbed94474478ea508d"],
    ["style.css","414252dd0334524556d71f7516681b770b1c0cea81e55a1e2e093bec65eb277a"],
    ["native.ts","e883e92355955cb429af52d32fce067ad6f8598bae8d4ed2ac97b93e6b228ae1"],
    ["overlays.ts","55a191c40813bf6ad8ed8d62c286dcb552c410cd415418407b9e865a9e7f412a"],
    ["audio.ts","013c43789e26f4e6ba1ace824b671d4fd4ef1a4f42085d4d44e2979c5343dfad"],
    ["windows.ts","2335c0b27f550fe43dc4006d8fd1dc8e3a8b8e7375a32be95172fb7e2f3a75d1"],
    ["video.ts","d62902bb573d812ab9dc07df4d50ea5df201c2610393e533523af7b35e26a0a9"],
    ["profiles.ts","44a9ed06220147100dfd7ac6218371a2421178789fb613a85eea104ac794f60d"],
    ["runtime.ts","d9fc7c486cd319e20406c6e8c7fe563c8cd8195f8c745d4029c480b7a90c905f"],
    ["windowState.ts","1952e385fe83dce36b9f176e6276537b5a6574c0e0eb231c87cebe8f06370378"],
    ["shortcuts.ts","05f4e852c06cfecd36bbc6402b7f000d7938b3c6983b86d9897d00d538129661"],
    ["displays.ts","99b82c67eaa1642067b263b5cd4886c93a7a057e6b2ac0e95b14bb726fc3dab6"],
    ["fullscreen.ts","929961594285148cbfaad2cb444daca86d0634bd1951596280dfbe43dd3ee74c"],
    ["diagnostics.ts","3f731018fcf779bec9db2a65f5e46f294fb3c58e2e6c929ae95cd549b1a79a54"],
    ["controller.ts","effe15cc3c373278bafa48f8dc6ac9786efbd1f524ba25dd6c070fa351ca69cd"]
]);
const preview112b = new Map([
    ["index.ts", "b5fa602ee0569b3621f904fa2148f9171aca405037f7e5a4ff8ee1745dc0dcf5"],
    ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
    ["ui.tsx", "ea5132e316f3e1d445bac56a99eb63d3d7a9bd72ad4dfe71d322345c41e5d857"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["native.ts", "e5c5d10ddeda6bcf9f5d95cd1822474d34e0aa0f2f84744e78077179100904b7"],
    ["overlays.ts", "20ea37d880f42b90dc79ccf6db835d81c222dcf72dc51bd55157b7ce98f46c33"],
    ["audio.ts", "472536a3935d15d17dfc729332d344c629ce364ce0f27caf49ebd0d6d5fea2ca"],
    ["windows.ts", "6a39d0ca3414c088b6d83cb29ef9437e3b817132acf74f6124bc4b1178844e8b"],
    ["video.ts", "a8657dd3c1bb5ffdb9ab2b0199cc5581e1070b022da29e61c9bd7c88fa1812dc"],
    ["profiles.ts", "2841bd6ee9b171d072dcc61c400fc8971d80a5164b17860c0ee0efe25af8b990"]
]);
const preview112a = new Map([
    ["audio.ts", "472536a3935d15d17dfc729332d344c629ce364ce0f27caf49ebd0d6d5fea2ca"],
    ["index.ts", "b19cc6393dac5585d74c28a15a497c1685e15ce700deb84994a7c39213584a31"],
    ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
    ["native.ts", "922ee9fb50c19dfa0e2b5f8cc02b549398da2790555211bd84797bb3332f9393"],
    ["overlays.ts", "c4fc035893afb4351fe8c6ca2d0cf5140992e84ce93b3339cd8665eb5d0ceb28"],
    ["profiles.ts", "db05963af18d1f95582729f6798d4c7f97a26c0d30f83a39885a83c11f9219c8"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["ui.tsx", "954e0c6ae3f502df5f6ad002308f0177fc0e37791a292d056c5f6f8f34d8ae1b"],
    ["video.ts", "a8657dd3c1bb5ffdb9ab2b0199cc5581e1070b022da29e61c9bd7c88fa1812dc"],
    ["windows.ts", "075bc21c7fe78b81327ba462f5397167495fd12660dd555fd475e7e913d54bf9"]
]);
const shipped111 = new Map([
    ["index.ts", "2ceeb6cc0adf7f049110d61de0e7d2ec101da51f423d05bb6eadfee9aebdb5a5"],
    ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
    ["ui.tsx", "4d80639aaca12cfb49cff37ee2ff006736f9507373ed3bccb1bff208d64af429"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["native.ts", "6f8b305fdf0844e567988dd4e78c6bd6d58c2aa391222a748fdcceb4cbbb192c"]
]);
// Exact 0.5.0 files shipped with the 0.6.x graphical installers.
const shipped05 = new Map([
    ["index.ts", "98733ba01c3ea1a64c7150fbcba125c6443cb25200b60f7db562da4c2089de4d"],
    ["ui.tsx", "663b9999af4e33499eefb54725bc229a5383dda155b6b109464ca2b603f35afe"],
    ["layout.ts", "10e63d7ff397e0c3d82c9df6c23bb97d7aa5f786d1df4a553536702bf8734227"],
    ["style.css", "188e3814aba75409ae54852580f793e8259add24361fc164e746651d52eea1a6"]
]);
// Verified 0.7.0 sources at 2a10208. Only accept complete, unmixed sets.
const shipped07 = new Map([
    ...shipped05,
    ["index.ts", "06b5f875f046db9e742f543a1cbcb05a2554bfcdaea9b06d634006c4a0c50dec"],
    ["ui.tsx", "751a5bd587cf5e02d3e2954607c30ff690a15f46e9e781b96135476c9866af9f"]
]);
// Complete v0.8.0 set from ef936c1.
const shipped08 = new Map([
    ["index.ts", "fe3bd64f3e1629e36a33004f54f6aedfb81b160bc85ec7e0034a0fa92aa9a5e7"],
    ["ui.tsx", "235e2c140971d28ff1211a680dbabe176db41cbe33528b498ad97b1f43d3e887"],
    ["layout.ts", "04659e36a05f184b3294cb08aecd01874afd4aac7c4617d9baa8c47e64f79a5c"],
    ["style.css", "3b7b0d352f02a0756eb47f1060b245461c90f88d3415e05a32c034812a7d2e15"]
]);
// Complete v0.9.0 set from 27d8d27.
const shipped09 = new Map([
    ["index.ts", "e7e449d3131c7fdf92a73c406bc9db8f8f3a332569fe4b9c53786f4cd9778d5f"],
    ["ui.tsx", "2a6676b406f2d2fba2f121de63425df85efce9b4a92d51e81fc7daa9ad76d6f8"],
    ["layout.ts", "de280459c18160e7c6fd8ae5b27ec7e8ec7bba020398d02d9cc6e632e47b8693"],
    ["style.css", "4dfd7df5f7350d0faf55b80f3a6453be42c28b60e496213eb0b525a55cfd26e0"]
]);
// v1.0.0, released from 4be2ea7. The layout module was unchanged.
const shipped10 = new Map([
    ...shipped09,
    ["index.ts", "232edac99871c34aecc8a1b1eb41ec590827b259e2496ee2934c199f8d1a2961"],
    ["ui.tsx", "0e25a2193f86125cd73e241cfa551d084809be1b893ecd81c51e0cc9c489d498"],
    ["style.css", "5a1bd0fd37d487202f630cf8e71a004eaaddb3798126cd72f84ca0357439fc18"]
]);
// v1.1.0, released from 34048ff.
const shipped11 = new Map([
    ...shipped10,
    ["index.ts", "3766dff0d143117850faefb2f08a57902a7c8f9b8e5eba2cb61c4e3da5897a6a"],
    ["ui.tsx", "68bd9e1d6d3eb3c0984c3d4157dea1e72121691c87cca48518ce2db0a563deb8"],
    ["layout.ts", "de280459c18160e7c6fd8ae5b27ec7e8ec7bba020398d02d9cc6e632e47b8693"]
]);
// Windows testers received eb6b2df with the same version label as the
// candidate. Require the complete set and always offer them an upgrade.
const preview111 = new Map([
    ...shipped11,
    ["index.ts", "e62aae3357d4192bd8e9ad18a21e8063277d54352563ae829efa2f959129f4f9"],
    ["ui.tsx", "8217039a831dfeb3afa3f9d13b68f5c7d5a8cde3c1172f21e95d2901e383fb54"],
    ["layout.ts", "5597fbeefaae5a5cd6a2f7ada8fc770acb72c6edd5a2584b4d3c9464c803cd1f"]
]);
// The next Windows test package was built locally from the working tree.
const preview111b = new Map([
    ...preview111,
    ["index.ts", "0f5293193cd2a5f00b9c8fbed4c20c7f97610bd9cc248b8a7960954b3ad3cad9"],
    ["ui.tsx", "c5f24460958cbff5dba6ddbe84686e70610a12b4e271c146a5cc5d32143fb291"]
]);
const preview111c = new Map([
    ...preview111,
    ["index.ts", "9138ae21b3932d1dc1992f0ee89b9bacf9a5b72658d8ef024a0d7b14810624b0"],
    ["ui.tsx", "473b6692ab2792b18e845ba6b390e3fa0f79454958ebc5af8e440f0265931188"]
]);
const preview111d = new Map([
    ...preview111c,
    ["index.ts", "10f2486c87367a0b457217cabffdd09cfd1bdc404aeb5c0ab73161430afcbe28"],
    ["ui.tsx", "0bbbff1c7fd7ac5bcf71218a1ed772daf1625944330bba72a1cf0507aee33180"],
    ["native.ts", "421d5d830e06fa4d5491cf373f7d53af34fd3b8caf24423103babeff24c0a7ba"]
]);
// Earlier local test build before camera support, kept for upgrade safety.
const preview111e = new Map([
    ...preview111d,
    ["index.ts", "32188fe1ad7d955c7ab22faaebefea6b535926dfa7e7dd2eb963bad2da6443ac"],
    ["ui.tsx", "fb017b81084c60cb117fa4900f01cfe90b1a4f9c5c29602f1ec95232ba8d8385"],
    ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
    ["native.ts", "503c2f238ad902eb251c047e06daaa7faab4b4eb86d4952916f134beaa472b79"]
]);
// Windows Test Build 5 introduced camera support.
const preview111f = new Map([
    ...preview111e,
    ["index.ts", "2e2cabd8f9fca77ff52efadb1add33d1b8fe20286a0bf81037c0300f62af1ba9"],
    ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
    ["native.ts", "173863d9366af94a32501c0c05c13951fbda37d4c52894b42502a82ea00cf850"],
    ["ui.tsx", "4e4499eb3fa2be0db771154be55c23d5db1e412419657bd96e8537e964130784"]
]);
// Last Windows preview before release. Keep edited copies protected.
const preview111g = new Map([
    ...preview111f,
    ["index.ts", "d5a51358781b82ccdf45ff190370cba756ac01b29e1cd6f19aa0cb465f6e1937"],
    ["native.ts", "2f8b07b1564fec9011e67031050a2a52b1ae2e352a29e6ccb709c32b95b40161"],
    ["ui.tsx", "55f3ccc8ec6e2cc4350d79bd54d8dbb8826e4ec91b69518cb66514a6059d13ea"]
]);
const previews111 = [preview111, preview111b, preview111c, preview111d, preview111e, preview111f, preview111g];

// New releases need one entry here. Keep the original labels for saved backups.
export const currentVersion = "1.3.4";
export const rollbackVersion = "1.3.0";
const rollbackLabel = rollbackVersion + "-stable";

// Only pass labels derived from an exact source inventory, never a saved manifest.
export function canRestore(plugin) {
    return plugin === currentVersion || plugin === rollbackLabel;
}

const releases = new Map([
    ["1.3.3-stable", shipped133],
    ["1.3.3-rc5", candidate133e],
    ["1.3.3-rc4", candidate133d],
    ["1.3.3-rc3", candidate133c],
    ["1.3.3-rc2", candidate133b],
    ["1.3.3-rc1", candidate133],
    ["1.3.2-stable", shipped132],
    ["1.3.2-rc1", candidate132],
    ["1.3.1-stable", shipped131],
    ["1.3.1-rc10", strip131],
    ["1.3.1-rc9", previews131],
    ["1.3.1-rc8", controls131],
    ["1.3.1-rc7", settings131],
    ["1.3.1-rc6", motion131],
    ["1.3.1-rc5", tabs131],
    ["1.3.1-rc4", layouts131],
    ["1.3.1-rc3", studio131],
    ["1.3.1-rc2", menu131],
    ["1.3.1-rc1", candidate131],
    ["1.3.0-stable", shipped130],
    ["1.2.12-stable", shipped1212],
    ["1.2.11-stable", shipped1211],
    ["1.2.10-stable", shipped1210],
    ["1.2.9-stable", shipped129],
    ["1.2.8-stable", shipped128],
    ["1.2.7-stable", shipped127],
    ["1.2.6-stable", shipped126],
    ["1.2.5-stable", shipped125],
    ["1.2.4-stable", shipped124],
    ["1.2.3-stable", shipped123],
    ["1.2.2-stable", shipped122],
    ["1.2.1-stable", shipped121],
    ["1.2.0-stable", shipped120],
    ["1.1.5", shipped115],
    ["1.1.4-stable", shipped114],
    ["1.1.3", shipped113],
    ["1.1.2-stable", shipped112]
]);

function sameInventory(current, ref) {
    return current.size === ref.size && [...ref].every(([file, hash]) => current.get(file) === hash);
}
export function installedVersion(current, packaged) {
    if (!current.size) return "None";
    const matches = ref => sameInventory(current, ref);
    if (matches(candidate112)) return "1.1.2-rc1";
    if (matches(preview112b)) return "1.1.2-test2";
    if (matches(preview112a)) return "1.1.2-test1";
    if (matches(shipped111)) return "1.1.1";
    if (previews111.some(matches)) return "1.1.1-test";
    if (matches(shipped11)) return "1.1.0";
    if (matches(shipped10)) return "1.0.0";
    if (matches(shipped09)) return "0.9.0";
    if (matches(shipped08)) return "0.8.0";
    if (matches(shipped07)) return "0.7.0";
    if (matches(shipped05)) return "0.5.0";
    if (matches(packaged ?? inventory(dirname(source)))) return currentVersion;
    for (const [label, hashes] of releases) if (matches(hashes)) return label;
    if (current.size === 1 && current.get("index.ts") === legacy030Hash) return "0.3.0";
    return "Older or incomplete";
}
const previous = new Set([
    "f3ba23c19df66d6318124e2fcb8745a5b05936c7c006ba707783257fb3b67d89",
    legacy030Hash,
    "f604d4868c5b12768254a9f557903e07d435b2e4ea00b6ff2936058644fb76f4",
    "e05689826f91929406747a390364401bbdae3ab0eb8e21b27023526eda6255bd",
    "6f0613038185fce4a835a8b1dcd43e3e80c3a6d8f3fd3a0fb826570e5f3e40ee",
    "dbf2e7c478bf20980590d0ab53c91251794127189927cfb1dcdc9407429d7d9c",
    "97af0cef5ecbbce9616dc185b78de4c44f3809f9d4d8841fe1bc81991c010767"
]);
export const clients = {
    Vencord: { repo: "Vendicated/Vencord", tested: "a27255465f7c22389c6347a666dce4d70153e520", fallback: "12.15.0" },
    Equicord: { repo: "Equicord/Equicord", tested: "3237f6c6ee13ee1bd836b38a003d9d58a26276f3", fallback: "12.28.0" }
};
const windows = process.platform === "win32";
const launcher = "Setup.cmd";
const git = windows ? "git.exe" : "git";
export function dataFolder(home, local) {
    return join(local || home, "StreamWindows");
}
export const base = dataFolder(homedir(), process.env.LOCALAPPDATA);
export const managed = name => join(base, "clients", name);
// Both entry points acquire the same checkout lock before any mutation.
// A separate connection lock serializes changes to one Discord installation.
export function acquireLock(folder, dir = base) {
    const path = existsSync(folder) ? realpathSync(folder) : resolve(folder);
    const key = createHash("sha256").update(windows ? path.toLowerCase() : path).digest("hex");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "setup-" + key + ".lock");
    const claim = path => {
        try { writeFileSync(path, String(process.pid), { flag: "wx", mode: 0o600 }); }
        catch (error) {
            if (error.code === "EEXIST") throw Error("Another setup is running. Wait for it to finish. If none is open, delete this file and rescan: " + path);
            throw error;
        }
    };
    if (abandoned(file)) {
        // Serialize recovery so a second setup cannot remove the new owner's lock.
        const guard = file + ".recover";
        claim(guard);
        try {
            if (abandoned(file)) {
                unlinkSync(file);
                console.log("Recovered the lock from an interrupted setup.");
            }
            claim(file);
        } finally { unlinkSync(guard); }
    } else claim(file);
    return () => {
        // Another setup may own the lock if this one was deleted by hand.
        if (existsSync(file) && readFileSync(file, "utf8") === String(process.pid)) unlinkSync(file);
    };
}
// A killed setup cannot remove its lock. Reclaim it only when its process is
// gone. Windows can reuse an ID, so any live process keeps the lock in place.
function abandoned(file) {
    const item = lstatSync(file, { throwIfNoEntry: false });
    if (!item?.isFile()) return false;
    let owner;
    try { owner = readFileSync(file, "utf8"); }
    catch { return false; }
    // Power loss can leave an empty file. A live setup writes its ID at once.
    if (!/^[1-9]\d{0,9}$/.test(owner)) return Date.now() - item.mtimeMs > 60000;
    try { process.kill(Number(owner), 0); return false; }
    catch (error) { return error.code === "ESRCH"; }
}
// Antivirus and search indexing briefly hold new files open. Windows then
// refuses to rename any parent folder, even though nothing is wrong with it.
// That program may also save a change, so callers can recheck before each try.
export function moveFolder(from, to, check = () => {}) {
    const deadline = Date.now() + 5000;
    for (;;) {
        check();
        try { return renameSync(from, to); }
        catch (error) {
            if (!windows || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || Date.now() >= deadline
                || lstatSync(to, { throwIfNoEntry: false })?.isDirectory()) throw error;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
        }
    }
}
const official = name => "https://github.com/" + clients[name].repo + ".git";
const json = path => JSON.parse(readFileSync(path, "utf8"));
// Use argv on Unix, including for source paths with spaces. Windows needs cmd
// for npm.cmd and pnpm.cmd. The arguments are fixed verbs and validated versions.
export function toolArgs(tool, args, win = windows) {
    if (!win) return [tool, args];
    return [process.env.ComSpec || "cmd.exe", ["/d", "/c", tool === "npm" ? "npm.cmd" : tool, ...args]];
}
function packageTool(tool, args, cwd, env) {
    const [file, argv] = toolArgs(tool, args);
    run(file, argv, cwd, env);
}

function run(file, args, cwd, env = process.env) {
    const result = spawnSync(file, args, { cwd, env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(file + " " + args.join(" ") + " failed. See the output above.");
}
function output(file, args, cwd, env = process.env) {
    const r = spawnSync(file, args, { cwd, env, encoding: "utf8", timeout: 20000 });
    return r.status === 0 ? r.stdout.trim() : "";
}
export function pin(value) {
    const match = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha(?:224|256|384|512)\.[a-f\d]+)?$/i.exec(value);
    if (!match) throw Error("The project's pnpm version is missing or unsupported. No package manager was guessed.");
    return match[1];
}
function inventory(dir) {
    const entries = new Map();
    for (const file of files) {
        const target = join(dir, file);
        const item = lstatSync(target, { throwIfNoEntry: false });
        if (!item) continue;
        if (!item.isFile() || item.nlink > 1) throw Error("Refusing a linked or non-file plugin path: " + target);
        entries.set(file, sha(target));
    }
    return entries;
}
// Only confirmed content mismatches can be skipped while looking for a backup.
export class ChangedBuild extends Error {}

function checkSource(dir) {
    // Check at inspection and again before staging. A plugin manager can
    // install its own checkout between these two steps.
    const plugins = dirname(dir);
    if (existsSync(plugins) && readdirSync(plugins).some(file => file.toLowerCase() === "streamwindows-plugin"))
        throw Error("Another StreamWindows copy exists in StreamWindows-Plugin. Update it with its plugin manager or choose a separate build to avoid a duplicate plugin.");
    if (["streamWindows.ts", "streamWindows.tsx", "streamWindows/index.tsx"].some(p => existsSync(join(plugins, p))))
        throw Error("Another StreamWindows entry was found. Choose a separate build to avoid a duplicate plugin.");
    const current = inventory(dir);
    const packaged = inventory(dirname(source));
    if (packaged.size !== files.length) throw Error("Extract the complete StreamWindows archive.");
    if (existsSync(dir) && readdirSync(dir).some(file => !current.has(file)))
        throw new ChangedBuild("Unexpected files in StreamWindows. Preserve this folder and choose a separate build.");
    const plugin = installedVersion(current, packaged);
    const legacy = current.size === 1 && previous.has(current.get("index.ts"));
    if (plugin === "Older or incomplete" && !legacy)
        throw new ChangedBuild("Unrecognized edits or incomplete StreamWindows files. Choose a separate build.");
    return { installed: current, plugin };
}
const sourcePaths = ["src", "src/userplugins", "src/userplugins/streamWindows", relative];
function checkBuildPaths(root, paths = [...sourcePaths, "dist"]) {
    for (const p of paths) {
        const path = join(root, p);
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("Refusing to write through a linked path: " + path);
    }
}
export function inspect(root, name) {
    if (!Object.hasOwn(clients, name)) throw Error("Unknown client");
    const manifest = json(join(root, "package.json"));
    const remote = output(git, ["-C", root, "config", "--get", "remote.origin.url"], here);
    const clean = url => url.replace(/^git@github\.com:/i, "https://github.com/")
        .replace(/\/$/, "").replace(/\.git$/i, "").toLowerCase();
    if (manifest.name !== name.toLowerCase() || clean(remote) !== clean(official(name)) ||
        ![".git", "src/plugins", "scripts/build/build.mjs", "pnpm-lock.yaml"].every(p => existsSync(join(root, p))))
        throw Error("This folder is not a verified " + name + " source checkout. Select the correct folder or create a separate build.");
    checkBuildPaths(root);
    const target = join(root, relative);
    const { installed, plugin } = checkSource(dirname(target));
    return { name, root, version: pin(manifest.packageManager), target, installed, plugin, dist: join(root, "dist"), script: manifest.scripts?.build };
}

export function discover(name, home = homedir(), folder = here) {
    const roots = [managed(name), join(folder, name), join(home, name), join(home, "Documents", name),
        join(home, "Documents", "GitHub", name), join(home, "Downloads", name)];
    const parent = dirname(managed(name));
    if (existsSync(parent)) {
        for (const child of readdirSync(parent)) {
            if (child.startsWith(name + "-")) roots.push(join(parent, child));
        }
    }
    for (const dir of [dirname(folder), join(home, "Downloads"), join(home, "Documents"), join(home, "Desktop")]) {
        for (const old of ["StreamWindows-0.2.0-Setup", "StreamWindows-0.2.1", "StreamWindows-0.2.2", "StreamWindows"])
            roots.push(join(dir, old, name));
    }
    const found = new Set();
    for (const path of roots) {
        try {
            if (json(join(path, "package.json")).name === name.toLowerCase() && existsSync(join(path, ".git")))
                found.add(realpathSync(path));
        } catch { /* Not a local checkout. */ }
    }
    return [...found];
}

export function clientRevision(root) {
    const revision = output(git, ["-C", root, "rev-parse", "--verify", "HEAD"], here);
    if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Cannot verify the current client revision.");
    return revision;
}
export function latestClient(name) {
    const ref = output(git, ["ls-remote", "--exit-code", official(name), "refs/heads/main"], here,
        { ...process.env, GIT_TERMINAL_PROMPT: "0" });
    const match = /^([a-f0-9]{40})\s+refs\/heads\/main$/.exec(ref);
    if (!match) throw Error("Could not check the latest client. Check GitHub access and try again.");
    return match[1];
}
export function checkoutClient(name, root, revision) {
    if (!/^[a-f0-9]{40}$/.test(revision) || existsSync(root)) throw Error("A new checkout and an exact revision are required.");
    console.log("Downloading " + name + " " + revision.slice(0, 10) + "…");
    // Stop a stalled download. Git otherwise waits indefinitely.
    const env = { GIT_HTTP_LOW_SPEED_LIMIT: "1000", GIT_HTTP_LOW_SPEED_TIME: "60", ...process.env };
    run(git, ["clone", "--depth", "1", "--branch", "main", "--no-checkout", official(name), root], here, env);
    if (clientRevision(root) !== revision)
        run(git, ["fetch", "--depth", "1", "origin", revision], root, env);
    // Only the new, empty checkout is changed. Leave the active branch alone.
    run(git, ["checkout", "-B", "main", revision], root);
    if (clientRevision(root) !== revision) throw Error("Client revision changed. Review the update again.");
}
// Older installers cloned straight into the managed folder. An interrupted
// first download left only Git data there, with no client files.
export function unfinishedClone(root) {
    try {
        if (!lstatSync(root).isDirectory()) return false;
        const entries = readdirSync(root, { withFileTypes: true });
        return entries.length === 1 && entries[0].name === ".git" && entries[0].isDirectory();
    } catch { return false; }
}
export function newCheckout(name, parent = dirname(managed(name))) {
    const preferred = join(parent, name);
    return existsSync(preferred) && !unfinishedClone(preferred) ? preferred + "-" + Date.now() : preferred;
}
// Give the checkout its managed name only when it is complete.
export function clone(name, root = newCheckout(name), checkout = checkoutClient) {
    mkdirSync(dirname(root), { recursive: true });
    if (unfinishedClone(root)) {
        const old = join(dirname(root), ".sw-unfinished-" + name + "-" + Date.now());
        moveFolder(root, old);
        console.log("Moved an unfinished download to " + old);
    }
    const stage = mkdtempSync(join(dirname(root), ".sw-download-"));
    try {
        const next = join(stage, name);
        checkout(name, next, clients[name].tested);
        moveFolder(next, root);
    } finally {
        try { rmSync(stage, { recursive: true, force: true, maxRetries: 5 }); }
        catch { console.warn("You can delete this incomplete download: " + stage); }
    }
    return root;
}

export function ensurePnpm(version, check = false) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid pnpm version.");
    const prefix = join(base, "tools", "pnpm-" + version + "-" + process.arch);
    const bin = windows ? prefix : join(prefix, "bin");
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
    // Use a single spelling of PATH on Windows, where environment keys are case-insensitive.
    for (const key of Object.keys(env)) if (key !== "PATH" && key.toUpperCase() === "PATH") delete env[key];
    const [file, argv] = toolArgs("pnpm", ["--version"]);
    const installed = () => output(file, argv, here, { ...env, COREPACK_ENABLE_NETWORK: "0" });
    if (installed() !== version) {
        if (check) throw Error("Missing pnpm " + version + ". Run " + launcher + " to install it.");
        console.log("Installing pnpm " + version + " privately under " + prefix);
        mkdirSync(prefix, { recursive: true });
        packageTool("npm", ["install", "--global", "--no-audit", "--no-fund",
            "--registry=https://registry.npmjs.org/", "pnpm@" + version], here, { ...env, npm_config_prefix: prefix });
        if (installed() !== version) throw Error("Could not verify pnpm " + version + ". Check npm output and retry.");
    }
    console.log("Ready: pnpm " + version);
    return env;
}

function buildEnvironment({ name, version }) {
    const env = ensurePnpm(version);
    // Equicord's packageManagerDependencies can lag its package.json pin.
    // We just verified that exact binary. Keep pnpm 12 from managing itself
    // again during install or build, leaving dependency checks frozen.
    if (name === "Equicord" && version.startsWith("12.")) {
        for (const key of Object.keys(env)) if (key.toLowerCase() === "pnpm_config_pm_on_fail") delete env[key];
        env.pnpm_config_pm_on_fail = "ignore";
    }
    return env;
}

export function rendererPath(name, dist) {
    return name === "Equicord" ? join(dist, "desktop", "renderer.js") : join(dist, "renderer.js");
}

// Early previews shared version numbers but differed in their markers and idle controls.
const builds = [
    { label: "1.1.1", action: "snapshot111", marker: "111_RELEASE" },
    { label: "1.1.2-test1", action: "snapshot112a", marker: "112_TEST1" },
    { label: "1.1.2-test2", action: "snapshot112b", marker: "112_TEST2" },
    { label: "1.1.2-rc1", action: "snapshot112rc1", marker: "112_RELEASE", idle: false }
];
// Revisions with the same version and controls need distinct markers on both halves.
const revisions = new Map([["131", "_2"], ["132", "_2"], ["133rc2", "_2"], ["133rc3", "_3"], ["133rc4", "_4"], ["133rc5", "_5"], ["133", "_6"]]);
for (const label of [currentVersion, ...releases.keys()]) {
    const [version, suffix] = label.split("-");
    const id = version.replaceAll(".", "");
    const key = id + (suffix?.startsWith("rc") ? suffix : "");
    const action = label === currentVersion ? "install" : "snapshot" + key;
    const marker = id + "_RELEASE" + (revisions.get(key) ?? "");
    builds.push({ label, action, marker, idle: true });
}

export function snapshotAction(plugin) {
    return builds.find(build => build.label === plugin)?.action;
}

export function verifyRenderer(name, dist, action = "install") {
    const renderer = rendererPath(name, dist), patcher = join(dirname(renderer), "patcher.js");
    if (lstatSync(dirname(renderer), { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error("Linked desktop build directory.");
    for (const path of [renderer, patcher]) {
        const st = lstatSync(path, { throwIfNoEntry: false });
        if (!st?.isFile() || st.nlink !== 1 || !st.size) throw new ChangedBuild("Missing or incomplete desktop build at " + path);
    }
    const bundle = readFileSync(renderer, "utf8");
    const helper = readFileSync(patcher, "utf8");
    const grip = bundle.includes("vc-stream-windows-grip");
    const manager = bundle.includes("vc-stream-windows-manager");
    const markers = (source, pattern) => new Set(source.match(pattern) ?? []);
    const natives = markers(helper, /(?<![\w$])SW_NATIVE_[\w$]+/g);
    const renderers = markers(bundle, /(?<![\w$])SW_RENDERER_[\w$]+/g);
    const unexpected = () => new ChangedBuild("Unexpected StreamWindows version in " + renderer + " or " + patcher);
    if (action === "remove") {
        if (grip || manager || natives.size || renderers.size) throw unexpected();
        return;
    }
    if (action === "rollback") action = snapshotAction(rollbackLabel);
    const build = builds.find(entry => entry.action === action);
    if (!build) throw unexpected();
    const version = build.label.split("-")[0].replaceAll(".", "\\.");
    const edgeMoves = bundle.includes("alignStreamWindowEdges");
    // Each 1.3.1 candidate added one feature. Reject missing and out-of-order features.
    const features = [edgeMoves, bundle.includes("vc-sw-standby"), bundle.includes("data-layout-sheet"),
        bundle.includes("vc-sw-layouts"), bundle.includes("data-sw-page"), bundle.includes("vc-sw-settings-dialog"),
        bundle.includes("vc-sw-tile-hint"), bundle.includes("data-sw-preview-fps"), bundle.includes("vc-sw-control-strip")];
    const candidate = /^snapshot131rc(\d+)$/.exec(action);
    const full = ["install", "snapshot131", "snapshot132rc1", "snapshot132", "snapshot133"].includes(action)
        || /^snapshot133rc\d+$/.test(action);
    const stage = candidate ? Number(candidate[1]) - 1 : full ? features.length : -1;
    if (!grip || !manager || !new RegExp("StreamWindows " + version + "(?![.\\d])").test(bundle)
        || natives.size !== 1 || !natives.has("SW_NATIVE_" + build.marker)
        || renderers.size !== 1 || !renderers.has("SW_RENDERER_" + build.marker)
        || bundle.includes("supportsStreamWindowSplit") !== helper.includes("supportsStreamWindowSplit")
        || edgeMoves !== helper.includes("alignStreamWindowEdges")
        || (stage >= 0 && features.some((present, i) => present !== (i < stage)))
        || (build.idle !== undefined && bundle.includes("data-sw-idle") !== build.idle))
        throw unexpected();
}

export function buildDesktop(project, action, progress = () => {}, ready = () => {}) {
    const env = buildEnvironment(project);
    const pnpm = (...args) => packageTool("pnpm", args, project.root, env);
    checkReplacement(project, action === "rollback", action === "remove");
    progress("dependencies");
    installDependencies(pnpm);
    ready();
    replaceAndBuild(project, () => {
        progress("build");
        console.log("Building " + project.name + "…");
        pnpm("build");
        progress("verify");
    }, undefined, action === "rollback", action === "remove");
}

// Downloads can take minutes or fail. Finish them while the existing plugin
// and build are still in place.
function installDependencies(pnpm) {
    console.log("Installing dependencies from the lockfile…");
    try { pnpm("install", "--frozen-lockfile"); }
    catch (error) { throw Error("Dependencies could not be installed. The existing plugin and build were not changed. " + error.message); }
}

function matchesRollback(folder) {
    if (!lstatSync(folder).isDirectory()) return false;
    const entries = readdirSync(folder, { withFileTypes: true });
    const sources = entries.filter(entry => !entry.isDirectory() || !["dist", "failed-dist"].includes(entry.name));
    return sources.length === shipped130.size && sources.every(entry => {
        const path = join(folder, entry.name);
        const expected = shipped130.get(entry.name);
        return expected && entry.isFile() && lstatSync(path).nlink === 1 && sha(path) === expected;
    });
}

// Rebuild from verified sources only. Never execute the saved client's build.
export function stableSource(name, dir = join(base, "backups")) {
    if (!Object.hasOwn(clients, name) || !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
    for (const child of readdirSync(dir).sort().reverse()) {
        if (!child.startsWith(name + "-")) continue;
        const folder = join(dir, child);
        try {
            if (matchesRollback(folder)) return join(folder, "index.ts");
        } catch (error) {
            // Unlike client snapshots, every eligible source is byte-for-byte identical.
            if (!["ENOENT", "EACCES", "EPERM", "EBUSY"].includes(error.code)) throw error;
            console.warn("Skipping an unreadable " + name + " source backup (" + error.code + ").");
        }
    }
}
function checkReplacement(project, rollback = false, remove = false, backupDir = join(base, "backups")) {
    const { name, target } = project;
    checkBuildPaths(project.root);
    const dir = dirname(target);
    const { installed: before, plugin } = checkSource(dir);
    if (!sameInventory(before, project.installed))
        throw Error("The plugin changed during setup. Please retry.");
    const input = rollback ? stableSource(name, backupDir) : source;
    if (rollback && (remove || plugin !== currentVersion || !input))
        throw Error("Rollback requires this " + currentVersion + " build and an intact " + rollbackVersion + " source backup for this client.");

    if (remove && (!before.size || readdirSync(dir).some(file => !before.has(file))))
        throw Error("Removal requires a recognized StreamWindows folder with no extra files.");
    return { before, plugin, input };
}
export function replaceAndBuild(project, build, backupDir = join(base, "backups"), rollback = false, remove = false, move = moveFolder) {
    const { name, target, dist } = project;
    const { before, plugin, input } = checkReplacement(project, rollback, remove, backupDir);
    const dir = dirname(target);
    const hadBuild = existsSync(dist), hadDir = existsSync(dir);
    let backup;
    function checkBackupFolder() {
        const stat = lstatSync(backupDir, { throwIfNoEntry: false });
        if (stat && !stat.isDirectory()) throw Error("Backups require a regular folder. Replace the link with a local directory at " + backupDir);
    }
    function createBackup() {
        mkdirSync(backupDir, { recursive: true });
        checkBackupFolder();
        // Keep pre-upgrade recovery files separate from selectable backups.
        const prefix = before.size && !canRestore(plugin) ? "retired-" : "";
        return mkdtempSync(join(backupDir, prefix + name + "-" + Date.now() + "-"));
    }
    if (before.size || hadBuild) {
        backup = createBackup();
        for (const file of before.keys()) copyFileSync(join(dir, file), join(backup, file));
        if (hadBuild) cpSync(dist, join(backup, "dist"), { recursive: true });
        console.log("Backup: " + backup);
    } else checkBackupFolder(); // A first build can still need somewhere to isolate partial output.
    mkdirSync(dir, { recursive: true });
    const desired = remove ? new Map() : rollback ? shipped130 : inventory(dirname(source));
    const touched = [];
    let moved = false, buildTouched = false;
    function sourceHash(path) {
        const item = lstatSync(path, { throwIfNoEntry: false });
        if (item && (!item.isFile() || item.nlink !== 1))
            throw Error("Refusing to replace a linked or non-file plugin path.");
        return item && sha(path);
    }
    // Stage on the checkout volume. A failed copy must never leave a partial
    // file at the destination or make an editor's work look like our output.
    function replaceFile(file, from, expected, next) {
        const dest = join(dir, file);
        const stage = mkdtempSync(join(project.root, ".sw-stage-"));
        const temp = join(stage, file);
        try {
            copyFileSync(join(from, file), temp);
            if (sourceHash(temp) !== next) throw Error("Invalid staged file: " + file);
            moveFolder(temp, dest, () => {
                checkBuildPaths(project.root, sourcePaths);
                if (sourceHash(dest) !== expected) throw Error("Plugin source changed during setup: " + file);
            });
        } finally {
            if (existsSync(temp)) unlinkSync(temp);
            rmdirSync(stage);
        }
    }
    try {
        for (const file of files) {
            const dest = join(dir, file);
            if (desired.get(file) === before.get(file)) continue;
            touched.push(file);
            if (desired.has(file)) replaceFile(file, dirname(input), before.get(file), desired.get(file));
            else {
                if (sourceHash(dest) !== before.get(file)) throw Error("Plugin source changed during setup: " + file);
                unlinkSync(dest);
            }
        }
        if (!sameInventory(inventory(dir), desired))
            throw Error("StreamWindows file verification failed.");
        // Empty userplugin directories are imported by both clients. Remove only
        // a verified empty directory and recreate it if the build fails.
        if (remove) {
            rmdirSync(dir);
            moved = true;
        }
        // An upstream command that silently does nothing must not pass
        // validation against the previous build. Both files are backed up.
        if (hadBuild) {
            const renderer = rendererPath(name, dist);
            if (lstatSync(dirname(renderer), { throwIfNoEntry: false })?.isSymbolicLink())
                throw Error("Linked desktop build directory.");
            for (const path of [renderer, join(dirname(renderer), "patcher.js")]) {
                const file = lstatSync(path, { throwIfNoEntry: false });
                if (!file) continue;
                if (!file.isFile() || file.nlink !== 1) throw Error("Linked build output.");
                unlinkSync(path);
                buildTouched = true;
            }
        }
        buildTouched = true;
        build();
        checkBuildPaths(project.root);
        if (remove ? existsSync(dir) : !sameInventory(checkSource(dir).installed, desired))
            throw Error("StreamWindows source changed during the build. Check local edits before retrying.");
        verifyRenderer(name, dist, remove ? "remove" : rollback ? "rollback" : "install");
    } catch (error) {
        const failures = [];
        let edited = false;
        function restoreFile(file) {
            const dest = join(dir, file);
            // A client build or an editor may have changed a staged file.
            const hash = sourceHash(dest);
            if (hash === before.get(file)) return;
            if (hash !== desired.get(file)) {
                edited = true;
                return;
            }
            if (before.has(file)) replaceFile(file, backup, hash, before.get(file));
            else unlinkSync(dest);
        }
        function restoreSources() {
            checkBuildPaths(project.root, sourcePaths);
            if (moved && !existsSync(dir)) mkdirSync(dir);
            for (const file of touched.reverse()) {
                try { restoreFile(file); }
                catch (problem) { failures.push(file + ": " + problem.message); }
            }
            if (!hadDir && existsSync(dir) && !readdirSync(dir).length) rmdirSync(dir);
        }
        function isolateBuild() {
            backup ??= createBackup();
            let retained = backup;
            try { move(dist, join(backup, "failed-dist")); }
            catch (moveError) {
                // An Advanced checkout may live on a different volume from backups.
                try {
                    retained = mkdtempSync(join(dirname(dist), ".sw-failed-"));
                    renameSync(dist, join(retained, "failed-dist"));
                } catch (localError) {
                    throw Error("Could not isolate the failed build. " + moveError.message + " " + localError.message);
                }
            }
            console.log("Incomplete build retained in " + retained);
        }
        try { restoreSources(); }
        catch (problem) { failures.push("plugin sources: " + problem.message); }
        if (buildTouched) {
            try {
                checkBuildPaths(project.root, ["dist"]);
                if (existsSync(dist)) isolateBuild();
                if (hadBuild) cpSync(join(backup, "dist"), dist, { recursive: true });
            }
            catch (problem) { failures.push("dist: " + problem.message); }
        }
        if (failures.length) throw Error(error.message + " Could not restore " + failures.join(", ") +
            (backup ? " Backup at " + backup : ""));
        if (edited) throw Error("No new build applied. Local edits were preserved. Check the plugin files before retrying. " + error.message);
        if (!buildTouched) throw Error("No new build applied. Plugin sources restored. " + error.message);
        throw Error("No new build applied. Previous plugin and build files restored where present. " + error.message);
    }
}

export async function main(name, mode = "setup") {
    if (!windows) throw Error("StreamWindows setup requires Windows.");
    if (!Object.hasOwn(clients, name) || !["setup", "tools", "check"].includes(mode)) throw Error("Start " + launcher + ".");
    const roots = discover(name);
    if (mode !== "setup") {
        const version = roots.length ? pin(json(join(roots[0], "package.json")).packageManager) : clients[name].fallback;
        ensurePnpm(version, mode === "check");
        console.log("Tools checked. Builds use the exact version pinned by the selected checkout.");
        return;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = async text => (await rl.question(text)).trim();
    const yes = async text => /^y(es)?$/i.test(await ask(text + " [y/N] "));
    let project, env, unlock, rollback = false;
    try {
        console.log("\n" + name + " source builds");
        roots.forEach((path, i) => console.log("  " + (i + 1) + ". " + path));
        console.log("  N. Download a fresh, separate " + name + " build");
        console.log("  P. Paste a source folder path\n  Q. Quit");
        const choice = (await ask("Choose a number or a letter: ")).toUpperCase();
        if (!choice || choice === "Q") return;
        let root;
        if (choice === "N") {
            const folder = newCheckout(name);
            unlock = acquireLock(folder);
            root = clone(name, folder);
        }
        else if (choice === "P") {
            const path = (await ask("Existing " + name + " source folder: ")).replace(/^"|"$/g, "");
            if (!path) return;
            root = realpathSync(resolve(path));
        } else if (/^[1-9]\d*$/.test(choice)) root = roots[Number(choice) - 1];
        if (!root) throw Error("Invalid selection.");
        unlock ??= acquireLock(root);
        project = inspect(root, name);
        if (project.plugin === currentVersion && stableSource(name)) {
            console.log("This folder already has StreamWindows 1.3.4.");
            const task = (await ask("Enter R to restore " + rollbackVersion + ", Q to quit, or press Enter to rebuild " + currentVersion + ": ")).toUpperCase();
            if (task === "Q") return;
            if (task && task !== "R") throw Error("Invalid choice.");
            rollback = task === "R";
        }
        const version = rollback ? rollbackVersion : currentVersion;
        const fresh = !existsSync(join(root, "node_modules", "esbuild", "package.json")) || !existsSync(rendererPath(name, project.dist));
        console.log("\nSelected: " + root + "\nPackage manager: pnpm " + project.version);
        console.log("Setup backs up the existing plugin and dist folder before rebuilding. Other plugins stay in place.");
        console.log("Only continue if you trust this checkout and its build scripts.");
        if (!await yes("Install the required tools and build StreamWindows " + version + " for " + name + "?")) return;
        env = buildEnvironment(project);
        const pnpm = (...args) => packageTool("pnpm", args, root, env);
        const install = fresh || await yes("Dependencies already exist. Refresh them from the lockfile?");
        const { checkInteractive, withConnectionLock } = await import("./native/worker.mjs");
        checkInteractive(project, false);
        if (install) {
            checkReplacement(project, rollback);
            installDependencies(pnpm);
            // Discord may have been reopened during a long download.
            checkInteractive(project, false);
        }
        replaceAndBuild(project, () => {
            // An existing build can use the official build entry directly without
            // prompting pnpm to resolve the entire dependency tree again.
            if (!install && project.script === "node --require=./scripts/suppressExperimentalWarnings.js scripts/build/build.mjs")
                run(process.execPath, ["--require=./scripts/suppressExperimentalWarnings.js", "scripts/build/build.mjs"], root, env);
            else pnpm("build");
        }, undefined, rollback);
        console.log("\nBuilt StreamWindows " + version + " for " + name + ".");
        console.log("If Discord already uses this checkout, choose N and fully restart Discord.");
        console.log("Otherwise, quit Discord from the system tray first.");
        console.log("Use only one mod per Discord installation. Remove any other active mod with its own installer first.");
        if (!await yes("Open the " + name + " installer to apply this build now?")) {
            console.log("No installer launched. To apply later, run " + launcher + " again and choose this checkout.");
            return;
        }
        withConnectionLock(() => {
            checkInteractive(project, true);
            packageTool("pnpm", ["inject"], project.root, env);
        });
        console.log("After installation, reopen Discord and enable StreamWindows in " + name + " > Plugins.");
    } finally {
        unlock?.();
        rl.close();
    }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main(process.argv[2], process.argv[3]).catch(error => {
        console.error("\nSetup error: " + error.message);
        process.exitCode = 1;
    });
}
