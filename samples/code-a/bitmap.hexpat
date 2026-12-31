#pragma description Windows bitmap
#pragma MIME image/bmp
#pragma endian little

import std.mem;

enum Compression : u32 { RGB = 0, RLE8 = 1, RLE4 = 2, BitFields = 3 };

struct FileHeader {
    char magic[2] [[color("FF5555")]];
    u32 size;
    padding[4];
    u32 dataOffset [[comment("Where the pixels start")]];
};

struct InfoHeader {
    u32 headerSize;
    s32 width, height;
    u16 planes, bitsPerPixel;
    Compression compression;
    u32 imageSize;
};

struct Pixel { u8 b, g, r; } [[color(std::format("{:02X}{:02X}{:02X}", r, g, b)), inline]];

struct Bitmap {
    FileHeader file;
    InfoHeader info;
    if (info.bitsPerPixel == 24)
        Pixel pixels[info.width * info.height] @ file.dataOffset;
};

std::assert(std::mem::read_string(0, 2) == "BM", "This is not a bitmap");
Bitmap bitmap @ 0x00;
