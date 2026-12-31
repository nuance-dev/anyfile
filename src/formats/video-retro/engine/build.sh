#!/bin/sh
# Builds retro.wasm: the parts of FFmpeg that read old game and computer video, and glue.c around them.
# FFmpeg is LGPL 2.1 or later and stays in this separate file; its source is unchanged. zlib has its own free licence.
# Needs clang and wasm-ld 18, the packages wasi-libc and libclang-rt-18-dev-wasm32 (SYS is where they are), curl, make.
#   SYS=/usr sh build.sh /tmp/some-empty-folder
set -e
HERE=$(cd "$(dirname "$0")" && pwd); W=${1:?a folder to work in}; SYS=${SYS:-/usr}; L=$SYS/lib/wasm32-wasi; RT=$(find "$SYS/lib/" -name libclang_rt.builtins-wasm32.a | head -1); FF=ffmpeg-7.1.3; Z=zlib-1.3.1
mkdir -p "$W"; cd "$W"
[ -d $FF ] || { curl -fsSL -o ff.tar.xz https://ffmpeg.org/releases/$FF.tar.xz; echo "f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe  ff.tar.xz" | sha256sum -c; tar xf ff.tar.xz; }
[ -d $Z ] || { curl -fsSL -o z.tgz https://github.com/madler/zlib/releases/download/v1.3.1/$Z.tar.gz; echo "9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23  z.tgz" | sha256sum -c; tar xzf z.tgz; }
cat > cc.sh <<C
#!/bin/sh
exec clang --target=wasm32-wasi -isystem $SYS/include/wasm32-wasi -I$W/$Z -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_GETPID -mbulk-memory -mnontrapping-fptoint "\$@"
C
chmod +x cc.sh
[ -f $Z/libz.a ] || (cd $Z; for f in adler32 crc32 inffast inflate inftrees zutil uncompr; do ../cc.sh -O2 -c $f.c -o $f.o; done; llvm-ar rcs libz.a *.o)
DEMUX=flic,smacker,bink,roq,idcin,dsicin,wsvqa,ea,ea_cdata,ipmovie,dxa,vmd,str,xa,thp,nuv,segafilm,cdg,amv,mtv,bethsoftvid,fourxm,avs,siff,sol,cdxl,rl2,jv,gdv,bfi,bmv,dfa,c93,tiertexseq,tmv,smush,wc3,yop,paf,mm,mv,rpl,argo_brp,smjpeg,anm,moflex,avi,mp3
DECODE=flic,smacker,smackaud,bink,binkaudio_dct,binkaudio_rdft,roq,roq_dpcm,idcin,dsicinvideo,dsicinaudio,vqa,adpcm_ima_ws,westwood_snd1,eatgv,eatgq,eatqi,eamad,eacmv,adpcm_ea,adpcm_ea_r1,adpcm_ea_r2,adpcm_ea_r3,adpcm_ea_xas,adpcm_ima_ea_eacs,adpcm_ima_ea_sead,vp6,interplay_video,interplay_dpcm,interplay_acm,dxa,vmdvideo,vmdaudio,mdec,adpcm_xa,adpcm_ea_maxis_xa,adpcm_thp,adpcm_thp_le,adpcm_psx,thp,nuv,mp3float,cinepak,adpcm_adx,cdgraphics,amv,adpcm_ima_amv,bethsoftvid,fourxm,adpcm_4xm,avs,vb,sol_dpcm,cdxl,rl2,jv,gdv,gremlin_dpcm,bfi,bmv_video,bmv_audio,dfa,c93,tiertexseqvideo,tmv,sanm,adpcm_vima,adpcm_ima_smjpeg,xan_wc3,xan_wc4,xan_dpcm,yop,adpcm_ima_apc,paf_video,paf_audio,mmvideo,mvc1,mvc2,sgirle,escape124,escape130,argo,adpcm_argo,mjpeg,anm,mobiclip,fastaudio,adpcm_ima_moflex,adpcm_ima_wav,adpcm_ms,adpcm_ima_qt,rawvideo,pcm_u8,pcm_s8,pcm_s8_planar,pcm_s16le,pcm_s16be,pcm_s16be_planar,pcm_s16le_planar,pcm_alaw,pcm_mulaw,pcm_vidc,adpcm_ima_acorn
cd $FF
[ -f ffbuild/config.mak ] && grep -q "^CONFIG_MP3_DEMUXER=yes" ffbuild/config.mak || ./configure --cc="$W/cc.sh" --ld="$W/cc.sh" --ar=llvm-ar --ranlib=llvm-ranlib --nm=llvm-nm --enable-cross-compile --target-os=none --arch=wasm32 \
  --disable-everything --disable-autodetect --enable-zlib --disable-asm --disable-pthreads --disable-w32threads --disable-os2threads --disable-network --disable-programs --disable-doc --disable-debug \
  --disable-avfilter --disable-avdevice --disable-swscale --disable-swresample --disable-postproc --disable-iconv --disable-runtime-cpudetect --disable-logging --optflags=-O2 \
  --extra-ldflags="-nostdlib -L$W/$Z -L$L -Wl,--no-entry -Wl,--no-gc-sections -lc -lm -lwasi-emulated-signal -lwasi-emulated-process-clocks -lwasi-emulated-getpid $RT" --enable-parser=mpegaudio --enable-demuxer=$DEMUX --enable-decoder=$DECODE
make -j1 libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a
"$W/cc.sh" -O2 -I. -c "$HERE/glue.c" -o "$W/glue.o"
wasm-ld --no-entry --gc-sections --strip-all --stack-first -z stack-size=1048576 --max-memory=1610612736 --export=vr_alloc --export=vr_open --export=vr_next --export=vr_info --export=vr_data --export=_initialize \
  -o "$HERE/retro.wasm" $L/crt1-reactor.o "$W/glue.o" libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a "$W/$Z/libz.a" $L/libc.a $L/libm.a $L/libwasi-emulated-signal.a $L/libwasi-emulated-process-clocks.a $L/libwasi-emulated-getpid.a "$RT"
ls -l "$HERE/retro.wasm"
