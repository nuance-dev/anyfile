#!/bin/sh
# Builds film.bin: libavformat, libavcodec, libswscale and libswresample (LGPL 2.1 or later, no GPL parts) with dav1d, libvpx, opus and zlib, all unchanged, as one WebAssembly file behind film.c.
# sh build.sh <empty folder>. Needs clang and lld 18, make, curl, pkg-config, and Debian's wasi-libc and libclang-rt-18-dev-wasm32 packages (unpacked here, not installed). About ten minutes on two cores.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(cd "$1" && pwd); T=$D/tc; P=$D/out; J=${JOBS:-2}; R=/usr/lib/llvm-18; export PATH=$T/bin:$R/bin:$PATH
mkdir -p $D/src $T/bin $T/inc $T/pt $T/rt/lib/wasi $P/include/vpx $P/include/opus $P/include/dav1d $P/pc
cd $D; curl -fsSL https://ffmpeg.org/releases/ffmpeg-7.1.1.tar.xz | tar xJ -C src; curl -fsSL https://downloads.xiph.org/releases/opus/opus-1.5.2.tar.gz | tar xz -C src
for u in webmproject/libvpx/tar.gz/refs/tags/v1.15.0 madler/zlib/tar.gz/refs/tags/v1.3.1 videolan/dav1d/tar.gz/refs/tags/1.5.1; do curl -fsSL https://codeload.github.com/$u | tar xz -C src; done
cd $T; apt-get download wasi-libc libclang-rt-18-dev-wasm32; for d in *.deb; do dpkg-deb -x $d sys; done; cp sys$R/lib/clang/18/lib/wasi/* rt/lib/wasi/; ln -sfn $R/lib/clang/18/include rt/include

# One thread and no jumps: errors that would jump stop the decoder instead, and the page reports them.
cat > inc/setjmp.h <<'X'
#ifndef STUB_SETJMP_H
#define STUB_SETJMP_H
typedef int jmp_buf[1]; typedef int sigjmp_buf[1];
#define setjmp(x) 0
#define sigsetjmp(x,y) 0
#define longjmp(x,y) __builtin_trap()
#define siglongjmp(x,y) __builtin_trap()
#endif
X
cat > pt/pthread.h <<'X'
#ifndef STUB_PTHREAD_H
#define STUB_PTHREAD_H
#define pthread_t stub_pthread_t
typedef int pthread_t; typedef int pthread_attr_t, pthread_mutex_t, pthread_mutexattr_t, pthread_cond_t, pthread_condattr_t, pthread_once_t;
#define PTHREAD_MUTEX_INITIALIZER 0
#define PTHREAD_ONCE_INIT 0
#define PTHREAD_COND_INITIALIZER 0
static inline int pthread_attr_init(pthread_attr_t *a){return 0;} static inline int pthread_attr_destroy(pthread_attr_t *a){return 0;} static inline int pthread_attr_setstacksize(pthread_attr_t *a, unsigned long s){return 0;}
static inline int pthread_mutex_init(pthread_mutex_t *m,const void *a){return 0;} static inline int pthread_mutex_destroy(pthread_mutex_t *m){return 0;} static inline int pthread_mutex_lock(pthread_mutex_t *m){return 0;} static inline int pthread_mutex_unlock(pthread_mutex_t *m){return 0;}
static inline int pthread_cond_init(pthread_cond_t *m,const void *a){return 0;} static inline int pthread_cond_destroy(pthread_cond_t *m){return 0;} static inline int pthread_cond_signal(pthread_cond_t *m){return 0;} static inline int pthread_cond_broadcast(pthread_cond_t *m){return 0;} static inline int pthread_cond_wait(pthread_cond_t *c,pthread_mutex_t *m){__builtin_trap();}
static inline int pthread_create(pthread_t *t,const pthread_attr_t *a,void*(*f)(void*),void*x){return 11;} static inline int pthread_join(pthread_t t,void **r){return 0;}
static inline int pthread_once(pthread_once_t *o,void(*f)(void)){if(!*o){*o=1;f();}return 0;}
#endif
X
cat > bin/wcc <<X
#!/bin/sh
exec clang --target=wasm32-wasi -resource-dir $T/rt -I$T/inc -Wno-unused-command-line-argument --sysroot=$T/sys/usr -isystem $T/sys/usr/include/wasm32-wasi -L$T/sys/usr/lib/wasm32-wasi -msimd128 -mbulk-memory -mnontrapping-fptoint -msign-ext -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_GETPID "\$@" -lwasi-emulated-signal -lwasi-emulated-process-clocks -lwasi-emulated-mman -lwasi-emulated-getpid
X
chmod +x bin/wcc

cd $D/src/zlib-1.3.1; for f in adler32 crc32 inflate inftrees inffast zutil deflate trees compress uncompr; do wcc -O3 -c $f.c -o $f.o; done; llvm-ar rcs $P/libz.a *.o; cp zlib.h zconf.h $P/include/
# The renames matter: wasm-ld takes private names of the same spelling in libavcodec for these, and the encoder then writes broken pictures.
cd $D/src/libvpx-1.15.0; CC=wcc CXX=wcc AR=llvm-ar LD=wcc ./configure --target=generic-gnu --disable-pic --disable-multithread --disable-unit-tests --disable-tools --disable-examples --disable-docs --disable-vp9 --disable-vp8-decoder --enable-realtime-only --disable-runtime-cpu-detect --extra-cflags="-O3 -Dvp8_mode_contexts=vpxl_mode_contexts -Dvp8_mbsplits=vpxl_mbsplits -Dvp8_mbsplit_count=vpxl_mbsplit_count -Dvpx_free=vpxl_free"
make -j$J libvpx.a || true; cp libvpx_g.a $P/libvpx.a; cp vpx/*.h $P/include/vpx/
cd $D/src/opus-1.5.2; ./configure --host=wasm32-wasi CC=wcc AR=llvm-ar RANLIB=llvm-ranlib CFLAGS="-O3" --disable-shared --disable-doc --disable-extra-programs --disable-stack-protector --disable-hardening --disable-rtcd --disable-intrinsics
make -j$J libopus.la CFLAGS="-O3 -Ddecode_pulses=opusl_decode_pulses -Dsilk_decode_frame=opusl_silk_decode_frame"; cp .libs/libopus.a $P/; cp include/*.h $P/include/opus/
cd $D/src/dav1d-1.5.1; sed 's/@VCS_TAG@/1.5.1/' include/vcs_version.h.in > include/vcs_version.h; mkdir -p o; for k in CONFIG_8BPC CONFIG_16BPC TRIM_DSP_FUNCTIONS HAVE_CLOCK_GETTIME HAVE_POSIX_MEMALIGN HAVE_SYS_TYPES_H HAVE_UNISTD_H HAVE_C11_GENERIC; do echo "#define $k 1"; done > config.h
for k in HAVE_ASM CONFIG_LOG CONFIG_MACOS_KPERF HAVE_MEMALIGN HAVE_ALIGNED_ALLOC HAVE_DLSYM HAVE_IO_H HAVE_PTHREAD_NP_H HAVE_GETAUXVAL HAVE_ELF_AUX_INFO HAVE_PTHREAD_GETAFFINITY_NP HAVE_PTHREAD_SETAFFINITY_NP HAVE_PTHREAD_SETNAME_NP HAVE_PTHREAD_SET_NAME_NP ENDIANNESS_BIG ARCH_AARCH64 ARCH_ARM ARCH_X86 ARCH_X86_64 ARCH_X86_32 ARCH_PPC64LE ARCH_RISCV ARCH_RV32 ARCH_RV64 ARCH_LOONGARCH ARCH_LOONGARCH32 ARCH_LOONGARCH64; do echo "#define $k 0"; done >> config.h
F="-O2 -std=c11 -D_GNU_SOURCE -I$T/pt -I. -Iinclude -Iinclude/dav1d -Isrc"; for f in cdf cpu ctx data decode dequant_tables getbits intra_edge itx_1d lf_mask lib log mem msac obu pal picture qm ref refmvs scan tables thread_task warpmv wedge; do wcc $F -c src/$f.c -o o/$f.o; done
for f in cdef_apply cdef fg_apply filmgrain ipred_prepare ipred itx lf_apply loopfilter looprestoration lr_apply mc recon; do for b in 8 16; do wcc $F -DBITDEPTH=$b -c src/${f}_tmpl.c -o o/${f}_$b.o; done; done; llvm-ar rcs $P/libdav1d.a o/*.o; cp include/dav1d/*.h $P/include/dav1d/
pc() { printf "Name: $1\nDescription: $1\nVersion: $2\nLibs: -L$P -l$3\nCflags: -I$P/include $4\n" > $P/pc/$1.pc; }; pc dav1d 1.5.1 dav1d; pc vpx 1.15.0 vpx; pc opus 1.5.2 opus "-I$P/include/opus"; pc zlib 1.3.1 z

VDEC=vp4,h264,hevc,vp3,theora,vp5,vp6,vp6a,vp6f,vp7,vp8,vp9,libdav1d,mpeg1video,mpeg2video,mpegvideo,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,mss1,mss2,msa1,mts2,wmv3image,vc1image,h261,h263,h263i,h263p,flv,flashsv,flashsv2,rv10,rv20,rv30,rv40,rv60,dvvideo,mjpeg,mjpegb,smvjpeg,mxpeg,sp5x,amv,cinepak,svq1,svq3,indeo2,indeo3,indeo4,indeo5,msvideo1,msrle,qtrle,rpza,smc,rawvideo,v210,v210x,v308,v408,v410,yuv4,ayuv,y41p,r210,r10k,avui,avrp,avrn,prores,dnxhd,cfhd,huffyuv,ffvhuff,hymt,ffv1,utvideo,lagarith,magicyuv,hap,dxv,png,tiff,targa,bmp,gif,tscc,tscc2,zmbv,fraps,eightbps,cyuv,aura,aura2,asv1,asv2,cljr,wnv1,vcr1,truemotion1,truemotion2,truemotion2rt,jpeg2000,jpegls,speedhq,hqx,hq_hqa,notchlc,g2m,screenpresso,aic,pixlet,vble,mimic,mvha,cllc,sheervideo,media100,dirac,snow,mszh,zlib,loco,ulti,qpeg,vixl,xl,msp2,camtasia,cscd,rscc,scpr,fic,fmvc,mscc,srgc,tdsc,vmnc,kmvc,dxtory,zerocodec,ylc,m101,mjpeg2000,rasc,wcmv,mwsc,cpia,frwu,escape124,escape130,qdraw,clearvideo,cavs,nuv,pdv,vb,svg
ADEC=aac,aac_latm,ac3,eac3,dca,mlp,truehd,mp1float,mp2float,mp3float,mp3adufloat,mp3on4float,opus,vorbis,flac,alac,als,ape,tta,wavpack,wmav1,wmav2,wmapro,wmalossless,wmavoice,cook,sipr,ra_144,ra_288,ralf,atrac3,atrac3al,atrac3p,atrac1,amrnb,amrwb,qcelp,evrc,g722,g723_1,g729,nellymoser,speex,qdm2,qdmc,mace3,mace6,gsm,gsm_ms,truespeech,dvaudio,s302m,imc,iac,siren,sonic,adpcm_ima_qt,adpcm_ima_wav,adpcm_ima_dk3,adpcm_ima_dk4,adpcm_ms,adpcm_swf,adpcm_yamaha,adpcm_ct,adpcm_g722,adpcm_g726,adpcm_g726le,adpcm_ima_amv,adpcm_ima_smjpeg,adpcm_sbpro_2,adpcm_sbpro_3,adpcm_sbpro_4,pcm_alaw,pcm_mulaw,pcm_bluray,pcm_dvd,pcm_f16le,pcm_f24le,pcm_f32be,pcm_f32le,pcm_f64be,pcm_f64le,pcm_lxf,pcm_s8,pcm_s8_planar,pcm_s16be,pcm_s16be_planar,pcm_s16le,pcm_s16le_planar,pcm_s24be,pcm_s24daud,pcm_s24le,pcm_s24le_planar,pcm_s32be,pcm_s32le,pcm_s32le_planar,pcm_s64be,pcm_s64le,pcm_u8,pcm_u16be,pcm_u16le,pcm_u24be,pcm_u24le,pcm_u32be,pcm_u32le
DEMUX=pva,mov,matroska,avi,mpegps,mpegts,mpegvideo,m4v,flv,live_flv,kux,asf,asf_o,rm,ivr,dv,mxf,yuv4mpegpipe,ivf,obu,av1,h264,hevc,h261,h263,cavsvideo,nut,ogg,mjpeg,mjpeg_2000,mpjpeg,smjpeg,gxf,wtv,vc1,vc1t,dirac,dnxhd,lxf,nsv,vivo,nuv,mxg,lmlm4,aac,mp3,ac3,eac3,rawvideo,avs,swf,speedhq,ffmetadata,iv8,dhav,imf
cd $D/src/ffmpeg-7.1.1; PKG_CONFIG_LIBDIR=$P/pc ./configure --cc=wcc --ld=wcc --ar=llvm-ar --ranlib=llvm-ranlib --nm=llvm-nm --enable-cross-compile --target-os=none --arch=wasm32 --cpu=generic --disable-asm --disable-inline-asm --disable-x86asm --disable-stripping --disable-debug --disable-doc --disable-programs --disable-everything --disable-network --disable-autodetect --disable-pthreads --disable-w32threads --disable-os2threads --disable-avdevice --disable-avfilter --disable-postproc --disable-runtime-cpudetect --disable-hwaccels --enable-zlib --enable-libvpx --enable-libopus --enable-libdav1d --enable-decoder=$VDEC,$ADEC --enable-demuxer=$DEMUX --enable-muxer=mp4,webm,mov,matroska --enable-encoder=libvpx_vp8,libopus,aac --enable-parsers --enable-bsfs --pkg-config-flags=--static --extra-cflags="-I$P/include -O2" --extra-ldflags="-L$P" --optflags=-O2
L=""; for l in avformat avcodec swscale swresample avutil; do make -j$J lib$l/lib$l.a; L="$L lib$l/lib$l.a"; done
wcc -O2 -mexec-model=reactor -Wl,--strip-all -Wl,--gc-sections -Wl,-z,stack-size=1048576 -Wl,--max-memory=2147483648 -I. -I$P/include -Wno-deprecated-declarations $HERE/film.c $L $P/libdav1d.a $P/libvpx.a $P/libopus.a $P/libz.a -lm -o $D/film.wasm
gzip -9nc $D/film.wasm > $HERE/film.bin
