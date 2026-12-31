// Separable Gaussian blur, one direction at a time
__constant sampler_t smp = CLK_NORMALIZED_COORDS_FALSE | CLK_ADDRESS_CLAMP_TO_EDGE | CLK_FILTER_NEAREST;

__kernel void blur(__read_only image2d_t src,
                   __write_only image2d_t dst,
                   __constant float *weights,
                   const int radius,
                   const int2 step)
{
    const int2 pos = (int2)(get_global_id(0), get_global_id(1));
    float4 sum = (float4)(0.0f);

    for (int i = -radius; i <= radius; i++)
        sum += weights[abs(i)] * read_imagef(src, smp, pos + i * step);

    write_imagef(dst, pos, sum);
}
