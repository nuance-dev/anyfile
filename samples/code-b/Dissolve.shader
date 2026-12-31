Shader "Custom/Dissolve"
{
    Properties
    {
        _MainTex ("Picture", 2D) = "white" {}
        _Noise ("Noise", 2D) = "gray" {}
        _Amount ("Amount", Range(0, 1)) = 0.3
        [HDR] _EdgeColor ("Edge", Color) = (4, 1.2, 0.2, 1)
    }

    SubShader
    {
        Tags { "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            sampler2D _MainTex, _Noise;
            float4 _MainTex_ST;
            float4 _EdgeColor;
            float _Amount;

            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };

            v2f vert (appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.uv = TRANSFORM_TEX(v.texcoord, _MainTex);
                return o;
            }

            fixed4 frag (v2f i) : SV_Target
            {
                float left = tex2D(_Noise, i.uv).r - _Amount;
                clip(left);
                fixed4 c = tex2D(_MainTex, i.uv);
                return left < 0.05 ? _EdgeColor : c;
            }
            ENDCG
        }
    }
    FallBack "Diffuse"
}
