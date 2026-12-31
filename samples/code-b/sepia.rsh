#pragma version(1)
#pragma rs java_package_name(org.example.filters)
#pragma rs_fp_relaxed

// Warms up a picture
float strength = 1.0f;

static const float3 kLuma = {0.299f, 0.587f, 0.114f};

uchar4 RS_KERNEL sepia(uchar4 in) {
    float4 c = rsUnpackColor8888(in);
    float grey = dot(c.rgb, kLuma);
    float3 warm = {grey * 1.07f, grey * 0.82f, grey * 0.62f};
    float3 mixed = mix(c.rgb, warm, strength);
    return rsPackColorTo8888(clamp(mixed, 0.0f, 1.0f));
}
