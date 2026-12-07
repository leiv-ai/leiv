# Kilder og lisenser for PDF-grafikk

Leiv bruker @napi-rs/canvas 1.1.1 til å gjøre PDF-sider om til bilder. [Last ned eller åpne merknader.zip](merknader.zip) for å lese utgivernes lisensvilkår, opphavsrett og patentmerknader. Mappen `kildekode/` i arkivet inneholder dessuten versjonene av de fire MPL-bibliotekene som grafikkpakken viser til. Dette er de originale kildearkivene fra det offentlige Rust-registeret. Filer med endelsen `.crate` kan pakkes ut som tar.gz.

Oversikten bygger på komponentlistene i de elleve plattformpakkene som følger av Leivs låsefil. Den omfatter også verktøy som bare brukes under bygging. Apple Silicon-binæren i beta 4 inneholder blant annet kode fra cssparser 0.38.0 og selectors 0.43.0. RISC-V-utgaven for Linux har med de samme komponentene bortsett fra libjxl og highway. Tabellen viser alle oppføringene for bibliotekene på tvers av plattformene.

De offentliggjorte Rust-pakkene er kontrollert mot SHA-256 i komponentlistene. Kilden til lokale deler av canvas og Skia er festet til den revisjonen utgiveren bygde fra. Se `KILDEFILER.tsv` i arkivet for opprinnelse og SHA-256 for hver enkelt fil. For pakker med flere lisensvalg er utgiverens lisensuttrykk beholdt. For ICU er tabellen basert på den medfølgende lisensfilen.

Denne programvaren bygger delvis på arbeidet til FreeType-teamet. This software is based in part on the work of the Independent JPEG Group.

| Komponent | Versjon eller revisjon | Vilkår | Kilde | Mappe i arkivet |
| --- | --- | --- | --- | --- |
| `allocator-api2` | `0.2.21` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/allocator-api2/allocator-api2-0.2.21.crate) | `merknader/allocator-api2-0.2.21/` |
| `anstyle` | `1.0.14` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/anstyle/anstyle-1.0.14.crate) | `merknader/anstyle-1.0.14/` |
| `anyhow` | `1.0.104` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/anyhow/anyhow-1.0.104.crate) | `merknader/anyhow-1.0.104/` |
| `base64-simd` | `0.8.0` | MIT | [Kilde](https://static.crates.io/crates/base64-simd/base64-simd-0.8.0.crate) | `merknader/base64-simd-0.8.0/` |
| `bitflags` | `2.13.2` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/bitflags/bitflags-2.13.2.crate) | `merknader/bitflags-2.13.2/` |
| `brotli` | `6d03dfbedda1615c4cba1211f8d81735575209c8` | MIT | [Kilde](https://skia.googlesource.com/external/github.com/google/brotli.git/+/6d03dfbedda1615c4cba1211f8d81735575209c8/) | `merknader/brotli/` |
| `bumpalo` | `3.20.3` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/bumpalo/bumpalo-3.20.3.crate) | `merknader/bumpalo-3.20.3/` |
| `bytemuck` | `1.25.2` | Zlib OR Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/bytemuck/bytemuck-1.25.2.crate) | `merknader/bytemuck-1.25.2/` |
| `bytemuck_derive` | `1.12.1` | Zlib OR Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/bytemuck_derive/bytemuck_derive-1.12.1.crate) | `merknader/bytemuck_derive-1.12.1/` |
| `canvas` | `0.1.0` | MIT | [Kilde](https://github.com/Brooooooklyn/canvas/tree/4627c0f8ddec93d8b25f2e24e6d7055a23b92691) | `merknader/canvas/` |
| `cc` | `1.11.0` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cc/cc-1.11.0.crate) | `merknader/cc-1.11.0/` |
| `cfb` | `0.14.0` | MIT | [Kilde](https://static.crates.io/crates/cfb/cfb-0.14.0.crate) | `merknader/cfb-0.14.0/` |
| `cfg-if` | `1.0.5` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cfg-if/cfg-if-1.0.5.crate) | `merknader/cfg-if-1.0.5/` |
| `clap` | `4.6.7` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/clap/clap-4.6.7.crate) | `merknader/clap-4.6.7/` |
| `clap_builder` | `4.6.7` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/clap_builder/clap_builder-4.6.7.crate) | `merknader/clap_builder-4.6.7/` |
| `clap_lex` | `1.1.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/clap_lex/clap_lex-1.1.1.crate) | `merknader/clap_lex-1.1.1/` |
| `cmake` | `0.1.58` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cmake/cmake-0.1.58.crate) | `merknader/cmake-0.1.58/` |
| `codespan-reporting` | `0.13.1` | Apache-2.0 | [Kilde](https://static.crates.io/crates/codespan-reporting/codespan-reporting-0.13.1.crate) | `merknader/codespan-reporting-0.13.1/` |
| `color_quant` | `1.1.0` | MIT | [Kilde](https://static.crates.io/crates/color_quant/color_quant-1.1.0.crate) | `merknader/color_quant-1.1.0/` |
| `convert_case` | `0.12.0` | MIT | [Kilde](https://static.crates.io/crates/convert_case/convert_case-0.12.0.crate) | `merknader/convert_case-0.12.0/` |
| `crc32fast` | `1.5.4` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/crc32fast/crc32fast-1.5.4.crate) | `merknader/crc32fast-1.5.4/` |
| `cssparser` | `0.38.0` | MPL-2.0 | [Kilde](https://static.crates.io/crates/cssparser/cssparser-0.38.0.crate) | `merknader/cssparser-0.38.0/` |
| `cssparser-macros` | `0.7.1` | MPL-2.0 | [Kilde](https://static.crates.io/crates/cssparser-macros/cssparser-macros-0.7.1.crate) | `merknader/cssparser-macros-0.7.1/` |
| `ctor` | `1.0.13` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/ctor/ctor-1.0.13.crate) | `merknader/ctor-1.0.13/` |
| `cxx` | `1.0.205` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cxx/cxx-1.0.205.crate) | `merknader/cxx-1.0.205/` |
| `cxx-build` | `1.0.205` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cxx-build/cxx-build-1.0.205.crate) | `merknader/cxx-build-1.0.205/` |
| `cxxbridge-cmd` | `1.0.205` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cxxbridge-cmd/cxxbridge-cmd-1.0.205.crate) | `merknader/cxxbridge-cmd-1.0.205/` |
| `cxxbridge-flags` | `1.0.205` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cxxbridge-flags/cxxbridge-flags-1.0.205.crate) | `merknader/cxxbridge-flags-1.0.205/` |
| `cxxbridge-macro` | `1.0.205` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/cxxbridge-macro/cxxbridge-macro-1.0.205.crate) | `merknader/cxxbridge-macro-1.0.205/` |
| `derive_more` | `2.1.1` | MIT | [Kilde](https://static.crates.io/crates/derive_more/derive_more-2.1.1.crate) | `merknader/derive_more-2.1.1/` |
| `derive_more-impl` | `2.1.1` | MIT | [Kilde](https://static.crates.io/crates/derive_more-impl/derive_more-impl-2.1.1.crate) | `merknader/derive_more-impl-2.1.1/` |
| `dtoa` | `1.0.11` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/dtoa/dtoa-1.0.11.crate) | `merknader/dtoa-1.0.11/` |
| `dtoa-short` | `0.3.5` | MPL-2.0 | [Kilde](https://static.crates.io/crates/dtoa-short/dtoa-short-0.3.5.crate) | `merknader/dtoa-short-0.3.5/` |
| `equivalent` | `1.0.3` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/equivalent/equivalent-1.0.3.crate) | `merknader/equivalent-1.0.3/` |
| `expat` | `6154446fccefbf3ca644894f598969113b0c7bcd` | MIT | [Kilde](https://chromium.googlesource.com/external/github.com/libexpat/libexpat.git/+/6154446fccefbf3ca644894f598969113b0c7bcd/) | `merknader/expat/` |
| `fastrand` | `2.5.0` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/fastrand/fastrand-2.5.0.crate) | `merknader/fastrand-2.5.0/` |
| `find-msvc-tools` | `0.1.15` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/find-msvc-tools/find-msvc-tools-0.1.15.crate) | `merknader/find-msvc-tools-0.1.15/` |
| `fnv` | `1.0.7` | Apache-2.0 / MIT | [Kilde](https://static.crates.io/crates/fnv/fnv-1.0.7.crate) | `merknader/fnv-1.0.7/` |
| `foldhash` | `0.2.0` | Zlib | [Kilde](https://static.crates.io/crates/foldhash/foldhash-0.2.0.crate) | `merknader/foldhash-0.2.0/` |
| `font-types` | `0.12.0` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/font-types/font-types-0.12.0.crate) | `merknader/font-types-0.12.0/` |
| `freetype` | `264b5fbf5b912b39f98d038bf75d39be0a73f21b` | FTL | [Kilde](https://chromium.googlesource.com/chromium/src/third_party/freetype2.git/+/264b5fbf5b912b39f98d038bf75d39be0a73f21b/) | `merknader/freetype/` |
| `futures` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures/futures-0.3.34.crate) | `merknader/futures-0.3.34/` |
| `futures-channel` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-channel/futures-channel-0.3.34.crate) | `merknader/futures-channel-0.3.34/` |
| `futures-core` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-core/futures-core-0.3.34.crate) | `merknader/futures-core-0.3.34/` |
| `futures-executor` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-executor/futures-executor-0.3.34.crate) | `merknader/futures-executor-0.3.34/` |
| `futures-io` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-io/futures-io-0.3.34.crate) | `merknader/futures-io-0.3.34/` |
| `futures-macro` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-macro/futures-macro-0.3.34.crate) | `merknader/futures-macro-0.3.34/` |
| `futures-sink` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-sink/futures-sink-0.3.34.crate) | `merknader/futures-sink-0.3.34/` |
| `futures-task` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-task/futures-task-0.3.34.crate) | `merknader/futures-task-0.3.34/` |
| `futures-util` | `0.3.34` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/futures-util/futures-util-0.3.34.crate) | `merknader/futures-util-0.3.34/` |
| `gif` | `0.14.2` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/gif/gif-0.14.2.crate) | `merknader/gif-0.14.2/` |
| `harfbuzz` | `9cb1fee51069b206effb4736e443b038d230789d` | MIT | [Kilde](https://chromium.googlesource.com/external/github.com/harfbuzz/harfbuzz.git/+/9cb1fee51069b206effb4736e443b038d230789d/) | `merknader/harfbuzz/` |
| `hashbrown` | `0.17.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/hashbrown/hashbrown-0.17.1.crate) | `merknader/hashbrown-0.17.1/` |
| `hermit-abi` | `0.5.3` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/hermit-abi/hermit-abi-0.5.3.crate) | `merknader/hermit-abi-0.5.3/` |
| `highway` | `457c891775a7397bdb0376bb1031e6e027af1c48` | Apache-2.0 | [Kilde](https://chromium.googlesource.com/external/github.com/google/highway.git/+/457c891775a7397bdb0376bb1031e6e027af1c48/) | `merknader/highway/` |
| `icu` | `d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738` | Unicode-3.0 og øvrige merknader i ICU LICENSE | [Kilde](https://chromium.googlesource.com/chromium/deps/icu.git/+/d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738/) | `merknader/icu/` |
| `imagesize` | `0.15.0` | MIT | [Kilde](https://static.crates.io/crates/imagesize/imagesize-0.15.0.crate) | `merknader/imagesize-0.15.0/` |
| `indexmap` | `2.14.2` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/indexmap/indexmap-2.14.2.crate) | `merknader/indexmap-2.14.2/` |
| `infer` | `0.22.0` | MIT | [Kilde](https://static.crates.io/crates/infer/infer-0.22.0.crate) | `merknader/infer-0.22.0/` |
| `itoa` | `1.0.18` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/itoa/itoa-1.0.18.crate) | `merknader/itoa-1.0.18/` |
| `js-sys` | `0.3.107` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/js-sys/js-sys-0.3.107.crate) | `merknader/js-sys-0.3.107/` |
| `libaom-sys` | `0.17.2+libaom.3.11.0` | BSD-2-Clause | [Kilde](https://static.crates.io/crates/libaom-sys/libaom-sys-0.17.2+libaom.3.11.0.crate) | `merknader/libaom-sys-0.17.2+libaom.3.11.0/` |
| `libavif` | `0.14.0` | BSD-2-Clause | [Kilde](https://static.crates.io/crates/libavif/libavif-0.14.0.crate) | `merknader/libavif-0.14.0/` |
| `libavif-sys` | `0.17.0+libavif.1.0.4` | BSD-2-Clause | [Kilde](https://static.crates.io/crates/libavif-sys/libavif-sys-0.17.0+libavif.1.0.4.crate) | `merknader/libavif-sys-0.17.0+libavif.1.0.4/` |
| `libc` | `0.2.191` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/libc/libc-0.2.191.crate) | `merknader/libc-0.2.191/` |
| `libjpeg-turbo` | `e14cbfaa85529d47f9f55b0f104a579c1061f9ad` | BSD-3-Clause AND IJG AND Zlib | [Kilde](https://chromium.googlesource.com/chromium/deps/libjpeg_turbo.git/+/e14cbfaa85529d47f9f55b0f104a579c1061f9ad/) | `merknader/libjpeg-turbo/` |
| `libjxl` | `332feb17d17311c748445f7ee75c4fb55cc38530` | BSD-3-Clause | [Kilde](https://chromium.googlesource.com/external/gitlab.com/wg1/jpeg-xl.git/+/332feb17d17311c748445f7ee75c4fb55cc38530/) | `merknader/libjxl/` |
| `libloading` | `0.9.0` | ISC | [Kilde](https://static.crates.io/crates/libloading/libloading-0.9.0.crate) | `merknader/libloading-0.9.0/` |
| `libmimalloc-sys2` | `0.1.65` | MIT | [Kilde](https://static.crates.io/crates/libmimalloc-sys2/libmimalloc-sys2-0.1.65.crate) | `merknader/libmimalloc-sys2-0.1.65/` |
| `libpng` | `d5515b5b8be3901aac04e5bd8bd5c89f287bcd33` | libpng-2.0 | [Kilde](https://skia.googlesource.com/third_party/libpng.git/+/d5515b5b8be3901aac04e5bd8bd5c89f287bcd33/) | `merknader/libpng/` |
| `libwebp` | `845d5476a866141ba35ac133f856fa62f0b7445f` | BSD-3-Clause | [Kilde](https://chromium.googlesource.com/webm/libwebp.git/+/845d5476a866141ba35ac133f856fa62f0b7445f/) | `merknader/libwebp/` |
| `link-cplusplus` | `1.0.12` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/link-cplusplus/link-cplusplus-1.0.12.crate) | `merknader/link-cplusplus-1.0.12/` |
| `log` | `0.4.35` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/log/log-0.4.35.crate) | `merknader/log-0.4.35/` |
| `memchr` | `2.8.3` | Unlicense OR MIT | [Kilde](https://static.crates.io/crates/memchr/memchr-2.8.3.crate) | `merknader/memchr-2.8.3/` |
| `mimalloc-safe` | `0.1.69` | MIT | [Kilde](https://static.crates.io/crates/mimalloc-safe/mimalloc-safe-0.1.69.crate) | `merknader/mimalloc-safe-0.1.69/` |
| `napi` | `3.16.1` | MIT | [Kilde](https://static.crates.io/crates/napi/napi-3.16.1.crate) | `merknader/napi-3.16.1/` |
| `napi-build` | `2.6.0` | MIT | [Kilde](https://static.crates.io/crates/napi-build/napi-build-2.6.0.crate) | `merknader/napi-build-2.6.0/` |
| `napi-derive` | `3.7.0` | MIT | [Kilde](https://static.crates.io/crates/napi-derive/napi-derive-3.7.0.crate) | `merknader/napi-derive-3.7.0/` |
| `napi-derive-backend` | `7.0.0` | MIT | [Kilde](https://static.crates.io/crates/napi-derive-backend/napi-derive-backend-7.0.0.crate) | `merknader/napi-derive-backend-7.0.0/` |
| `napi-sys` | `3.4.1` | MIT | [Kilde](https://static.crates.io/crates/napi-sys/napi-sys-3.4.1.crate) | `merknader/napi-sys-3.4.1/` |
| `new_debug_unreachable` | `1.0.6` | MIT | [Kilde](https://static.crates.io/crates/new_debug_unreachable/new_debug_unreachable-1.0.6.crate) | `merknader/new_debug_unreachable-1.0.6/` |
| `nohash-hasher` | `0.2.0` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/nohash-hasher/nohash-hasher-0.2.0.crate) | `merknader/nohash-hasher-0.2.0/` |
| `num_cpus` | `1.17.0` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/num_cpus/num_cpus-1.17.0.crate) | `merknader/num_cpus-1.17.0/` |
| `outref` | `0.5.2` | MIT | [Kilde](https://static.crates.io/crates/outref/outref-0.5.2.crate) | `merknader/outref-0.5.2/` |
| `phf` | `0.14.0` | MIT | [Kilde](https://static.crates.io/crates/phf/phf-0.14.0.crate) | `merknader/phf-0.14.0/` |
| `phf_generator` | `0.14.0` | MIT | [Kilde](https://static.crates.io/crates/phf_generator/phf_generator-0.14.0.crate) | `merknader/phf_generator-0.14.0/` |
| `phf_macros` | `0.14.0` | MIT | [Kilde](https://static.crates.io/crates/phf_macros/phf_macros-0.14.0.crate) | `merknader/phf_macros-0.14.0/` |
| `phf_shared` | `0.14.0` | MIT | [Kilde](https://static.crates.io/crates/phf_shared/phf_shared-0.14.0.crate) | `merknader/phf_shared-0.14.0/` |
| `pin-project-lite` | `0.2.17` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/pin-project-lite/pin-project-lite-0.2.17.crate) | `merknader/pin-project-lite-0.2.17/` |
| `precomputed-hash` | `0.1.1` | MIT | [Kilde](https://static.crates.io/crates/precomputed-hash/precomputed-hash-0.1.1.crate) | `merknader/precomputed-hash-0.1.1/` |
| `proc-macro2` | `1.0.107` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/proc-macro2/proc-macro2-1.0.107.crate) | `merknader/proc-macro2-1.0.107/` |
| `quote` | `1.0.47` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/quote/quote-1.0.47.crate) | `merknader/quote-1.0.47/` |
| `read-fonts` | `0.40.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/read-fonts/read-fonts-0.40.1.crate) | `merknader/read-fonts-0.40.1/` |
| `roxmltree` | `0.21.2` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/roxmltree/roxmltree-0.21.2.crate) | `merknader/roxmltree-0.21.2/` |
| `rustc-hash` | `2.1.3` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/rustc-hash/rustc-hash-2.1.3.crate) | `merknader/rustc-hash-2.1.3/` |
| `rustc_version` | `0.4.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/rustc_version/rustc_version-0.4.1.crate) | `merknader/rustc_version-0.4.1/` |
| `rustversion` | `1.0.23` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/rustversion/rustversion-1.0.23.crate) | `merknader/rustversion-1.0.23/` |
| `scratch` | `1.0.9` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/scratch/scratch-1.0.9.crate) | `merknader/scratch-1.0.9/` |
| `selectors` | `0.43.0` | MPL-2.0 | [Kilde](https://static.crates.io/crates/selectors/selectors-0.43.0.crate) | `merknader/selectors-0.43.0/` |
| `semver` | `1.0.28` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/semver/semver-1.0.28.crate) | `merknader/semver-1.0.28/` |
| `serde` | `1.0.229` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/serde/serde-1.0.229.crate) | `merknader/serde-1.0.229/` |
| `serde_core` | `1.0.229` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/serde_core/serde_core-1.0.229.crate) | `merknader/serde_core-1.0.229/` |
| `serde_derive` | `1.0.229` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/serde_derive/serde_derive-1.0.229.crate) | `merknader/serde_derive-1.0.229/` |
| `serde_json` | `1.0.154` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/serde_json/serde_json-1.0.154.crate) | `merknader/serde_json-1.0.154/` |
| `servo_arc` | `0.6.0` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/servo_arc/servo_arc-0.6.0.crate) | `merknader/servo_arc-0.6.0/` |
| `shlex` | `2.0.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/shlex/shlex-2.0.1.crate) | `merknader/shlex-2.0.1/` |
| `siphasher` | `1.0.4` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/siphasher/siphasher-1.0.4.crate) | `merknader/siphasher-1.0.4/` |
| `skia-fontations` | `0.0.0` | MIT for byggefiler i canvas, BSD-3-Clause for Skias skriftrasterisering | [Kilde](https://github.com/Brooooooklyn/canvas/tree/4627c0f8ddec93d8b25f2e24e6d7055a23b92691/crates/skia-fontations) | `merknader/canvas/ og merknader/skia/` |
| `skrifa` | `0.43.2` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/skrifa/skrifa-0.43.2.crate) | `merknader/skrifa-0.43.2/` |
| `slab` | `0.4.12` | MIT | [Kilde](https://static.crates.io/crates/slab/slab-0.4.12.crate) | `merknader/slab-0.4.12/` |
| `smallvec` | `1.16.4` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/smallvec/smallvec-1.16.4.crate) | `merknader/smallvec-1.16.4/` |
| `stable_deref_trait` | `1.2.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/stable_deref_trait/stable_deref_trait-1.2.1.crate) | `merknader/stable_deref_trait-1.2.1/` |
| `strsim` | `0.11.1` | MIT | [Kilde](https://static.crates.io/crates/strsim/strsim-0.11.1.crate) | `merknader/strsim-0.11.1/` |
| `syn` | `2.0.119` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/syn/syn-2.0.119.crate) | `merknader/syn-2.0.119/` |
| `syn` | `3.0.9` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/syn/syn-3.0.9.crate) | `merknader/syn-3.0.9/` |
| `termcolor` | `1.4.1` | Unlicense OR MIT | [Kilde](https://static.crates.io/crates/termcolor/termcolor-1.4.1.crate) | `merknader/termcolor-1.4.1/` |
| `thiserror` | `2.0.21` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/thiserror/thiserror-2.0.21.crate) | `merknader/thiserror-2.0.21/` |
| `thiserror-impl` | `2.0.21` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/thiserror-impl/thiserror-impl-2.0.21.crate) | `merknader/thiserror-impl-2.0.21/` |
| `tokio` | `1.54.1` | MIT | [Kilde](https://static.crates.io/crates/tokio/tokio-1.54.1.crate) | `merknader/tokio-1.54.1/` |
| `tokio-stream` | `0.1.19` | MIT | [Kilde](https://static.crates.io/crates/tokio-stream/tokio-stream-0.1.19.crate) | `merknader/tokio-stream-0.1.19/` |
| `unicode-ident` | `1.0.27` | (MIT OR Apache-2.0) AND Unicode-3.0 | [Kilde](https://static.crates.io/crates/unicode-ident/unicode-ident-1.0.27.crate) | `merknader/unicode-ident-1.0.27/` |
| `unicode-segmentation` | `1.13.3` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/unicode-segmentation/unicode-segmentation-1.13.3.crate) | `merknader/unicode-segmentation-1.13.3/` |
| `unicode-width` | `0.2.3` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/unicode-width/unicode-width-0.2.3.crate) | `merknader/unicode-width-0.2.3/` |
| `uuid` | `1.29.0` | Apache-2.0 OR MIT | [Kilde](https://static.crates.io/crates/uuid/uuid-1.29.0.crate) | `merknader/uuid-1.29.0/` |
| `vsimd` | `0.8.0` | MIT | [Kilde](https://static.crates.io/crates/vsimd/vsimd-0.8.0.crate) | `merknader/vsimd-0.8.0/` |
| `wasm-bindgen` | `0.2.130` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/wasm-bindgen/wasm-bindgen-0.2.130.crate) | `merknader/wasm-bindgen-0.2.130/` |
| `wasm-bindgen-macro` | `0.2.130` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/wasm-bindgen-macro/wasm-bindgen-macro-0.2.130.crate) | `merknader/wasm-bindgen-macro-0.2.130/` |
| `wasm-bindgen-macro-support` | `0.2.130` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/wasm-bindgen-macro-support/wasm-bindgen-macro-support-0.2.130.crate) | `merknader/wasm-bindgen-macro-support-0.2.130/` |
| `wasm-bindgen-shared` | `0.2.130` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/wasm-bindgen-shared/wasm-bindgen-shared-0.2.130.crate) | `merknader/wasm-bindgen-shared-0.2.130/` |
| `web-time` | `1.1.0` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/web-time/web-time-1.1.0.crate) | `merknader/web-time-1.1.0/` |
| `weezl` | `0.1.12` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/weezl/weezl-0.1.12.crate) | `merknader/weezl-0.1.12/` |
| `winapi-util` | `0.1.11` | Unlicense OR MIT | [Kilde](https://static.crates.io/crates/winapi-util/winapi-util-0.1.11.crate) | `merknader/winapi-util-0.1.11/` |
| `windows-link` | `0.2.1` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/windows-link/windows-link-0.2.1.crate) | `merknader/windows-link-0.2.1/` |
| `windows-sys` | `0.61.2` | MIT OR Apache-2.0 | [Kilde](https://static.crates.io/crates/windows-sys/windows-sys-0.61.2.crate) | `merknader/windows-sys-0.61.2/` |
| `wuffs` | `e3f919ccfe3ef542cfc983a82146070258fb57f8` | Apache-2.0 | [Kilde](https://skia.googlesource.com/external/github.com/google/wuffs-mirror-release-c.git/+/e3f919ccfe3ef542cfc983a82146070258fb57f8/) | `merknader/wuffs/` |
| `zlib` | `646b7f569718921d7d4b5b8e22572ff6c76f2596` | Zlib | [Kilde](https://chromium.googlesource.com/chromium/src/third_party/zlib/+/646b7f569718921d7d4b5b8e22572ff6c76f2596/) | `merknader/zlib/` |
| `zmij` | `1.0.23` | MIT | [Kilde](https://static.crates.io/crates/zmij/zmij-1.0.23.crate) | `merknader/zmij-1.0.23/` |

Skias skriftrasterisering ligger i [Skias kildekode](https://github.com/google/skia/tree/b94213a11b3a2edadfae89f0c57a7f4ab72772c9/src/ports/fontations). Lisensmerknaden for Skia ligger i `merknader/skia/LICENSE` i arkivet.
