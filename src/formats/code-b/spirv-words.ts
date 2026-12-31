// Names and operands from the SPIR-V grammar, Copyright 2014-2024 The Khronos Group Inc., MIT licence.
// One instruction a line: number, name, operand kinds (row numbers in KINDS, with ? or *). Kinds: name, category, then value=name:parameters.
export const OPS = `0 Nop
1 Undef 58 59
2 SourceContinued 64
3 Source 11 63 62? 64?
4 SourceExtension 64
5 Name 62 64
6 MemberName 62 63 64
7 String 59 64
8 Line 62 63 63
10 Extension 64
11 ExtInstImport 59 64
12 ExtInst 58 59 62 67 62*
14 MemoryModel 13 14
15 EntryPoint 12 62 64 62*
16 ExecutionMode 62 15
17 Capability 37
19 TypeVoid 59
20 TypeBool 59
21 TypeInt 59 63 63
22 TypeFloat 59 63 53?
23 TypeVector 59 62 63
24 TypeMatrix 59 62 63
25 TypeImage 59 62 17 63 63 63 63 20 29?
26 TypeSampler 59
27 TypeSampledImage 59 62
28 TypeArray 59 62 62
29 TypeRuntimeArray 59 62
30 TypeStruct 59 62*
31 TypeOpaque 59 64
32 TypePointer 59 16 62
33 TypeFunction 59 62 62*
34 TypeEvent 59
35 TypeDeviceEvent 59
36 TypeReserveId 59
37 TypeQueue 59
38 TypePipe 59 29
39 TypeForwardPointer 62 16
41 ConstantTrue 58 59
42 ConstantFalse 58 59
43 Constant 58 59 66
44 ConstantComposite 58 59 62*
45 ConstantSampler 58 59 18 63 19
46 ConstantNull 58 59
48 SpecConstantTrue 58 59
49 SpecConstantFalse 58 59
50 SpecConstant 58 59 66
51 SpecConstantComposite 58 59 62*
52 SpecConstantOp 58 59 68
54 Function 58 59 4 62
55 FunctionParameter 58 59
56 FunctionEnd
57 FunctionCall 58 59 62 62*
59 Variable 58 59 16 62?
60 ImageTexelPointer 58 59 62 62 62
61 Load 58 59 62 6?
62 Store 62 62 6?
63 CopyMemory 62 62 6? 6?
64 CopyMemorySized 62 62 62 6? 6?
65 AccessChain 58 59 62 62*
66 InBoundsAccessChain 58 59 62 62*
67 PtrAccessChain 58 59 62 62 62*
68 ArrayLength 58 59 62 63
69 GenericPtrMemSemantics 58 59 62
70 InBoundsPtrAccessChain 58 59 62 62 62*
71 Decorate 62 32
72 MemberDecorate 62 63 32
73 DecorationGroup 59
74 GroupDecorate 62 62*
75 GroupMemberDecorate 62 70*
77 VectorExtractDynamic 58 59 62 62
78 VectorInsertDynamic 58 59 62 62 62
79 VectorShuffle 58 59 62 62 63*
80 CompositeConstruct 58 59 62*
81 CompositeExtract 58 59 62 63*
82 CompositeInsert 58 59 62 62 63*
83 CopyObject 58 59 62
84 Transpose 58 59 62
86 SampledImage 58 59 62 62
87 ImageSampleImplicitLod 58 59 62 62 0?
88 ImageSampleExplicitLod 58 59 62 62 0
89 ImageSampleDrefImplicitLod 58 59 62 62 62 0?
90 ImageSampleDrefExplicitLod 58 59 62 62 62 0
91 ImageSampleProjImplicitLod 58 59 62 62 0?
92 ImageSampleProjExplicitLod 58 59 62 62 0
93 ImageSampleProjDrefImplicitLod 58 59 62 62 62 0?
94 ImageSampleProjDrefExplicitLod 58 59 62 62 62 0
95 ImageFetch 58 59 62 62 0?
96 ImageGather 58 59 62 62 62 0?
97 ImageDrefGather 58 59 62 62 62 0?
98 ImageRead 58 59 62 62 0?
99 ImageWrite 62 62 62 0?
100 Image 58 59 62
101 ImageQueryFormat 58 59 62
102 ImageQueryOrder 58 59 62
103 ImageQuerySizeLod 58 59 62 62
104 ImageQuerySize 58 59 62
105 ImageQueryLod 58 59 62 62
106 ImageQueryLevels 58 59 62
107 ImageQuerySamples 58 59 62
109 ConvertFToU 58 59 62
110 ConvertFToS 58 59 62
111 ConvertSToF 58 59 62
112 ConvertUToF 58 59 62
113 UConvert 58 59 62
114 SConvert 58 59 62
115 FConvert 58 59 62
116 QuantizeToF16 58 59 62
117 ConvertPtrToU 58 59 62
118 SatConvertSToU 58 59 62
119 SatConvertUToS 58 59 62
120 ConvertUToPtr 58 59 62
121 PtrCastToGeneric 58 59 62
122 GenericCastToPtr 58 59 62
123 GenericCastToPtrExplicit 58 59 62 16
124 Bitcast 58 59 62
126 SNegate 58 59 62
127 FNegate 58 59 62
128 IAdd 58 59 62 62
129 FAdd 58 59 62 62
130 ISub 58 59 62 62
131 FSub 58 59 62 62
132 IMul 58 59 62 62
133 FMul 58 59 62 62
134 UDiv 58 59 62 62
135 SDiv 58 59 62 62
136 FDiv 58 59 62 62
137 UMod 58 59 62 62
138 SRem 58 59 62 62
139 SMod 58 59 62 62
140 FRem 58 59 62 62
141 FMod 58 59 62 62
142 VectorTimesScalar 58 59 62 62
143 MatrixTimesScalar 58 59 62 62
144 VectorTimesMatrix 58 59 62 62
145 MatrixTimesVector 58 59 62 62
146 MatrixTimesMatrix 58 59 62 62
147 OuterProduct 58 59 62 62
148 Dot 58 59 62 62
149 IAddCarry 58 59 62 62
150 ISubBorrow 58 59 62 62
151 UMulExtended 58 59 62 62
152 SMulExtended 58 59 62 62
154 Any 58 59 62
155 All 58 59 62
156 IsNan 58 59 62
157 IsInf 58 59 62
158 IsFinite 58 59 62
159 IsNormal 58 59 62
160 SignBitSet 58 59 62
161 LessOrGreater 58 59 62 62
162 Ordered 58 59 62 62
163 Unordered 58 59 62 62
164 LogicalEqual 58 59 62 62
165 LogicalNotEqual 58 59 62 62
166 LogicalOr 58 59 62 62
167 LogicalAnd 58 59 62 62
168 LogicalNot 58 59 62
169 Select 58 59 62 62 62
170 IEqual 58 59 62 62
171 INotEqual 58 59 62 62
172 UGreaterThan 58 59 62 62
173 SGreaterThan 58 59 62 62
174 UGreaterThanEqual 58 59 62 62
175 SGreaterThanEqual 58 59 62 62
176 ULessThan 58 59 62 62
177 SLessThan 58 59 62 62
178 ULessThanEqual 58 59 62 62
179 SLessThanEqual 58 59 62 62
180 FOrdEqual 58 59 62 62
181 FUnordEqual 58 59 62 62
182 FOrdNotEqual 58 59 62 62
183 FUnordNotEqual 58 59 62 62
184 FOrdLessThan 58 59 62 62
185 FUnordLessThan 58 59 62 62
186 FOrdGreaterThan 58 59 62 62
187 FUnordGreaterThan 58 59 62 62
188 FOrdLessThanEqual 58 59 62 62
189 FUnordLessThanEqual 58 59 62 62
190 FOrdGreaterThanEqual 58 59 62 62
191 FUnordGreaterThanEqual 58 59 62 62
194 ShiftRightLogical 58 59 62 62
195 ShiftRightArithmetic 58 59 62 62
196 ShiftLeftLogical 58 59 62 62
197 BitwiseOr 58 59 62 62
198 BitwiseXor 58 59 62 62
199 BitwiseAnd 58 59 62 62
200 Not 58 59 62
201 BitFieldInsert 58 59 62 62 62 62
202 BitFieldSExtract 58 59 62 62 62
203 BitFieldUExtract 58 59 62 62 62
204 BitReverse 58 59 62
205 BitCount 58 59 62
207 DPdx 58 59 62
208 DPdy 58 59 62
209 Fwidth 58 59 62
210 DPdxFine 58 59 62
211 DPdyFine 58 59 62
212 FwidthFine 58 59 62
213 DPdxCoarse 58 59 62
214 DPdyCoarse 58 59 62
215 FwidthCoarse 58 59 62
218 EmitVertex
219 EndPrimitive
220 EmitStreamVertex 62
221 EndStreamPrimitive 62
224 ControlBarrier 61 61 60
225 MemoryBarrier 61 60
227 AtomicLoad 58 59 62 61 60
228 AtomicStore 62 61 60 62
229 AtomicExchange 58 59 62 61 60 62
230 AtomicCompareExchange 58 59 62 61 60 60 62 62
231 AtomicCompareExchangeWeak 58 59 62 61 60 60 62 62
232 AtomicIIncrement 58 59 62 61 60
233 AtomicIDecrement 58 59 62 61 60
234 AtomicIAdd 58 59 62 61 60 62
235 AtomicISub 58 59 62 61 60 62
236 AtomicSMin 58 59 62 61 60 62
237 AtomicUMin 58 59 62 61 60 62
238 AtomicSMax 58 59 62 61 60 62
239 AtomicUMax 58 59 62 61 60 62
240 AtomicAnd 58 59 62 61 60 62
241 AtomicOr 58 59 62 61 60 62
242 AtomicXor 58 59 62 61 60 62
245 Phi 58 59 71*
246 LoopMerge 62 62 3
247 SelectionMerge 62 2
248 Label 59
249 Branch 62
250 BranchConditional 62 62 62 63*
251 Switch 62 62 69*
252 Kill
253 Return
254 ReturnValue 62
255 Unreachable
256 LifetimeStart 62 63
257 LifetimeStop 62 63
259 GroupAsyncCopy 58 59 61 62 62 62 62 62
260 GroupWaitEvents 61 62 62
261 GroupAll 58 59 61 62
262 GroupAny 58 59 61 62
263 GroupBroadcast 58 59 61 62 62
264 GroupIAdd 58 59 61 35 62
265 GroupFAdd 58 59 61 35 62
266 GroupFMin 58 59 61 35 62
267 GroupUMin 58 59 61 35 62
268 GroupSMin 58 59 61 35 62
269 GroupFMax 58 59 61 35 62
270 GroupUMax 58 59 61 35 62
271 GroupSMax 58 59 61 35 62
274 ReadPipe 58 59 62 62 62 62
275 WritePipe 58 59 62 62 62 62
276 ReservedReadPipe 58 59 62 62 62 62 62 62
277 ReservedWritePipe 58 59 62 62 62 62 62 62
278 ReserveReadPipePackets 58 59 62 62 62 62
279 ReserveWritePipePackets 58 59 62 62 62 62
280 CommitReadPipe 62 62 62 62
281 CommitWritePipe 62 62 62 62
282 IsValidReserveId 58 59 62
283 GetNumPipePackets 58 59 62 62 62
284 GetMaxPipePackets 58 59 62 62 62
285 GroupReserveReadPipePackets 58 59 61 62 62 62 62
286 GroupReserveWritePipePackets 58 59 61 62 62 62 62
287 GroupCommitReadPipe 61 62 62 62 62
288 GroupCommitWritePipe 61 62 62 62 62
291 EnqueueMarker 58 59 62 62 62 62
292 EnqueueKernel 58 59 62 62 62 62 62 62 62 62 62 62 62*
293 GetKernelNDrangeSubGroupCount 58 59 62 62 62 62 62
294 GetKernelNDrangeMaxSubGroupSize 58 59 62 62 62 62 62
295 GetKernelWorkGroupSize 58 59 62 62 62 62
296 GetKernelPreferredWorkGroupSizeMultiple 58 59 62 62 62 62
297 RetainEvent 62
298 ReleaseEvent 62
299 CreateUserEvent 58 59
300 IsValidEvent 58 59 62
301 SetUserEventStatus 62 62
302 CaptureEventProfilingInfo 62 62 62
303 GetDefaultQueue 58 59
304 BuildNDRange 58 59 62 62 62
305 ImageSparseSampleImplicitLod 58 59 62 62 0?
306 ImageSparseSampleExplicitLod 58 59 62 62 0
307 ImageSparseSampleDrefImplicitLod 58 59 62 62 62 0?
308 ImageSparseSampleDrefExplicitLod 58 59 62 62 62 0
309 ImageSparseSampleProjImplicitLod 58 59 62 62 0?
310 ImageSparseSampleProjExplicitLod 58 59 62 62 0
311 ImageSparseSampleProjDrefImplicitLod 58 59 62 62 62 0?
312 ImageSparseSampleProjDrefExplicitLod 58 59 62 62 62 0
313 ImageSparseFetch 58 59 62 62 0?
314 ImageSparseGather 58 59 62 62 62 0?
315 ImageSparseDrefGather 58 59 62 62 62 0?
316 ImageSparseTexelsResident 58 59 62
317 NoLine
318 AtomicFlagTestAndSet 58 59 62 61 60
319 AtomicFlagClear 62 61 60
320 ImageSparseRead 58 59 62 62 0?
321 SizeOf 58 59 62
322 TypePipeStorage 59
323 ConstantPipeStorage 58 59 63 63 63
324 CreatePipeFromPipeStorage 58 59 62
325 GetKernelLocalSizeForSubgroupCount 58 59 62 62 62 62 62
326 GetKernelMaxNumSubgroups 58 59 62 62 62 62
327 TypeNamedBarrier 59
328 NamedBarrierInitialize 58 59 62
329 MemoryNamedBarrier 62 61 60
330 ModuleProcessed 64
331 ExecutionModeId 62 15
332 DecorateId 62 32
333 GroupNonUniformElect 58 59 61
334 GroupNonUniformAll 58 59 61 62
335 GroupNonUniformAny 58 59 61 62
336 GroupNonUniformAllEqual 58 59 61 62
337 GroupNonUniformBroadcast 58 59 61 62 62
338 GroupNonUniformBroadcastFirst 58 59 61 62
339 GroupNonUniformBallot 58 59 61 62
340 GroupNonUniformInverseBallot 58 59 61 62
341 GroupNonUniformBallotBitExtract 58 59 61 62 62
342 GroupNonUniformBallotBitCount 58 59 61 35 62
343 GroupNonUniformBallotFindLSB 58 59 61 62
344 GroupNonUniformBallotFindMSB 58 59 61 62
345 GroupNonUniformShuffle 58 59 61 62 62
346 GroupNonUniformShuffleXor 58 59 61 62 62
347 GroupNonUniformShuffleUp 58 59 61 62 62
348 GroupNonUniformShuffleDown 58 59 61 62 62
349 GroupNonUniformIAdd 58 59 61 35 62 62?
350 GroupNonUniformFAdd 58 59 61 35 62 62?
351 GroupNonUniformIMul 58 59 61 35 62 62?
352 GroupNonUniformFMul 58 59 61 35 62 62?
353 GroupNonUniformSMin 58 59 61 35 62 62?
354 GroupNonUniformUMin 58 59 61 35 62 62?
355 GroupNonUniformFMin 58 59 61 35 62 62?
356 GroupNonUniformSMax 58 59 61 35 62 62?
357 GroupNonUniformUMax 58 59 61 35 62 62?
358 GroupNonUniformFMax 58 59 61 35 62 62?
359 GroupNonUniformBitwiseAnd 58 59 61 35 62 62?
360 GroupNonUniformBitwiseOr 58 59 61 35 62 62?
361 GroupNonUniformBitwiseXor 58 59 61 35 62 62?
362 GroupNonUniformLogicalAnd 58 59 61 35 62 62?
363 GroupNonUniformLogicalOr 58 59 61 35 62 62?
364 GroupNonUniformLogicalXor 58 59 61 35 62 62?
365 GroupNonUniformQuadBroadcast 58 59 61 62 62
366 GroupNonUniformQuadSwap 58 59 61 62 62
400 CopyLogical 58 59 62
401 PtrEqual 58 59 62 62
402 PtrNotEqual 58 59 62 62
403 PtrDiff 58 59 62 62
4160 ColorAttachmentReadEXT 58 59 62 62?
4161 DepthAttachmentReadEXT 58 59 62?
4162 StencilAttachmentReadEXT 58 59 62?
4163 TypeTensorARM 59 62 62? 62?
4164 TensorReadARM 58 59 62 62 72?
4165 TensorWriteARM 62 62 62 72?
4166 TensorQuerySizeARM 58 59 62 62
4181 GraphConstantARM 58 59 63
4182 GraphEntryPointARM 62 64 62*
4183 GraphARM 58 59
4184 GraphInputARM 58 59 62 62*
4185 GraphSetOutputARM 62 62 62*
4186 GraphEndARM
4190 TypeGraphARM 59 63 62*
4195 BitcastExtractEXT 58 59 62 62
4416 TerminateInvocation
4417 TypeUntypedPointerKHR 59 16
4418 UntypedVariableKHR 58 59 16 62? 62?
4419 UntypedAccessChainKHR 58 59 62 62 62*
4420 UntypedInBoundsAccessChainKHR 58 59 62 62 62*
4421 SubgroupBallotKHR 58 59 62
4422 SubgroupFirstInvocationKHR 58 59 62
4423 UntypedPtrAccessChainKHR 58 59 62 62 62 62*
4424 UntypedInBoundsPtrAccessChainKHR 58 59 62 62 62 62*
4425 UntypedArrayLengthKHR 58 59 62 62 63
4426 UntypedPrefetchKHR 62 62 62? 62? 62?
4427 FmaKHR 58 59 62 62 62
4428 SubgroupAllKHR 58 59 62
4429 SubgroupAnyKHR 58 59 62
4430 SubgroupAllEqualKHR 58 59 62
4431 GroupNonUniformRotateKHR 58 59 61 62 62 62?
4432 SubgroupReadInvocationKHR 58 59 62 62
4433 ExtInstWithForwardRefsKHR 58 59 62 67 62*
4434 UntypedGroupAsyncCopyKHR 58 59 62 62 62 62 62 62 62 6? 6?
4445 TraceRayKHR 62 62 62 62 62 62 62 62 62 62 62
4446 ExecuteCallableKHR 62 62
4447 ConvertUToAccelerationStructureKHR 58 59 62
4448 IgnoreIntersectionKHR
4449 TerminateRayKHR
4450 SDot 58 59 62 62 41?
4451 UDot 58 59 62 62 41?
4452 SUDot 58 59 62 62 41?
4453 SDotAccSat 58 59 62 62 62 41?
4454 UDotAccSat 58 59 62 62 62 41?
4455 SUDotAccSat 58 59 62 62 62 41?
4456 TypeCooperativeMatrixKHR 59 62 61 62 62 62
4457 CooperativeMatrixLoadKHR 58 59 62 62 62? 6?
4458 CooperativeMatrixStoreKHR 62 62 62 62? 6?
4459 CooperativeMatrixMulAddKHR 58 59 62 62 62 42?
4460 CooperativeMatrixLengthKHR 58 59 62
4461 ConstantCompositeReplicateEXT 58 59 62
4462 SpecConstantCompositeReplicateEXT 58 59 62
4463 CompositeConstructReplicateEXT 58 59 62
4472 TypeRayQueryKHR 59
4473 RayQueryInitializeKHR 62 62 62 62 62 62 62 62
4474 RayQueryTerminateKHR 62
4475 RayQueryGenerateIntersectionKHR 62 62
4476 RayQueryConfirmIntersectionKHR 62
4477 RayQueryProceedKHR 58 59 62
4479 RayQueryGetIntersectionTypeKHR 58 59 62 62
4480 ImageSampleWeightedQCOM 58 59 62 62 62
4481 ImageBoxFilterQCOM 58 59 62 62 62
4482 ImageBlockMatchSSDQCOM 58 59 62 62 62 62 62
4483 ImageBlockMatchSADQCOM 58 59 62 62 62 62 62
4497 BitCastArrayQCOM 58 59 62
4500 ImageBlockMatchWindowSSDQCOM 58 59 62 62 62 62 62
4501 ImageBlockMatchWindowSADQCOM 58 59 62 62 62 62 62
4502 ImageBlockMatchGatherSSDQCOM 58 59 62 62 62 62 62
4503 ImageBlockMatchGatherSADQCOM 58 59 62 62 62 62 62
4505 BFloat16MulAddQCOM 58 59 62 62 62
4537 ImageVectorReadQCOM 58 59 62 62 62 57
4538 ImageVectorWriteQCOM 62 62 57 20 62 62
4540 CompositeConstructCoopMatQCOM 58 59 62
4541 CompositeExtractCoopMatQCOM 58 59 62
4542 ExtractSubArrayQCOM 58 59 62 62
4545 ImageGatherQCOM 58 59 62 62 62 62 0?
5000 GroupIAddNonUniformAMD 58 59 61 35 62
5001 GroupFAddNonUniformAMD 58 59 61 35 62
5002 GroupFMinNonUniformAMD 58 59 61 35 62
5003 GroupUMinNonUniformAMD 58 59 61 35 62
5004 GroupSMinNonUniformAMD 58 59 61 35 62
5005 GroupFMaxNonUniformAMD 58 59 61 35 62
5006 GroupUMaxNonUniformAMD 58 59 61 35 62
5007 GroupSMaxNonUniformAMD 58 59 61 35 62
5011 FragmentMaskFetchAMD 58 59 62 62
5012 FragmentFetchAMD 58 59 62 62 62
5056 ReadClockKHR 58 59 61
5074 AllocateNodePayloadsAMDX 58 59 61 62 62
5075 EnqueueNodePayloadsAMDX 62
5076 TypeNodePayloadArrayAMDX 59 62
5078 FinishWritingNodePayloadAMDX 58 59 62
5090 NodePayloadArrayLengthAMDX 58 59 62
5101 IsNodePayloadValidAMDX 58 59 62 62
5103 ConstantStringAMDX 59 64
5104 SpecConstantStringAMDX 59 64
5110 GroupNonUniformQuadAllKHR 58 59 62
5111 GroupNonUniformQuadAnyKHR 58 59 62
5115 TypeBufferEXT 59 16
5119 BufferPointerEXT 58 59 62
5121 AbortKHR 62 62
5126 UntypedImageTexelPointerEXT 58 59 62 62 62 62
5127 MemberDecorateIdEXT 62 63 32
5129 ConstantSizeOfEXT 58 59 62
5147 ConstantDataKHR 58 59 63*
5148 SpecConstantDataKHR 58 59 63*
5158 PoisonKHR 58 59
5159 FreezeKHR 58 59 62
5193 GetInstanceCustomIndexAtLevelAMDX 58 59 62
5194 GetInstanceIdAtLevelAMDX 58 59 62
5195 GetObjectToWorldAtLevelAMDX 58 59 62
5196 GetWorldToObjectAtLevelAMDX 58 59 62
5197 RayQueryGetIntersectionInstanceLevelAMDX 58 59 62 62
5198 RayQueryGetIntersectionInstanceCustomIndexAtLevelAMDX 58 59 62 62 62
5199 RayQueryGetIntersectionInstanceIdAtLevelAMDX 58 59 62 62 62
5200 RayQueryGetIntersectionObjectToWorldAtLevelAMDX 58 59 62 62 62
5201 RayQueryGetIntersectionWorldToObjectAtLevelAMDX 58 59 62 62 62
5249 HitObjectRecordHitMotionNV 62 62 62 62 62 62 62 62 62 62 62 62 62 62
5250 HitObjectRecordHitWithIndexMotionNV 62 62 62 62 62 62 62 62 62 62 62 62 62
5251 HitObjectRecordMissMotionNV 62 62 62 62 62 62 62
5252 HitObjectGetWorldToObjectNV 58 59 62
5253 HitObjectGetObjectToWorldNV 58 59 62
5254 HitObjectGetObjectRayDirectionNV 58 59 62
5255 HitObjectGetObjectRayOriginNV 58 59 62
5256 HitObjectTraceRayMotionNV 62 62 62 62 62 62 62 62 62 62 62 62 62
5257 HitObjectGetShaderRecordBufferHandleNV 58 59 62
5258 HitObjectGetShaderBindingTableRecordIndexNV 58 59 62
5259 HitObjectRecordEmptyNV 62
5260 HitObjectTraceRayNV 62 62 62 62 62 62 62 62 62 62 62 62
5261 HitObjectRecordHitNV 62 62 62 62 62 62 62 62 62 62 62 62 62
5262 HitObjectRecordHitWithIndexNV 62 62 62 62 62 62 62 62 62 62 62 62
5263 HitObjectRecordMissNV 62 62 62 62 62 62
5264 HitObjectExecuteShaderNV 62 62
5265 HitObjectGetCurrentTimeNV 58 59 62
5266 HitObjectGetAttributesNV 62 62
5267 HitObjectGetHitKindNV 58 59 62
5268 HitObjectGetPrimitiveIndexNV 58 59 62
5269 HitObjectGetGeometryIndexNV 58 59 62
5270 HitObjectGetInstanceIdNV 58 59 62
5271 HitObjectGetInstanceCustomIndexNV 58 59 62
5272 HitObjectGetWorldRayDirectionNV 58 59 62
5273 HitObjectGetWorldRayOriginNV 58 59 62
5274 HitObjectGetRayTMaxNV 58 59 62
5275 HitObjectGetRayTMinNV 58 59 62
5276 HitObjectIsEmptyNV 58 59 62
5277 HitObjectIsHitNV 58 59 62
5278 HitObjectIsMissNV 58 59 62
5279 ReorderThreadWithHitObjectNV 62 62? 62?
5280 ReorderThreadWithHintNV 62 62
5281 TypeHitObjectNV 59
5283 ImageSampleFootprintNV 58 59 62 62 62 62 0?
5288 TypeVectorIdEXT 59 62 62
5289 CooperativeVectorMatrixMulNV 58 59 62 62 62 62 62 62 62 62 62 62? 42?
5290 CooperativeVectorOuterProductAccumulateNV 62 62 62 62 62 62 62?
5291 CooperativeVectorReduceSumAccumulateNV 62 62 62
5292 CooperativeVectorMatrixMulAddNV 58 59 62 62 62 62 62 62 62 62 62 62 62 62 62? 42?
5293 CooperativeMatrixConvertUseEXT 58 59 62
5294 EmitMeshTasksEXT 62 62 62 62?
5295 SetMeshOutputsEXT 62 62
5296 GroupNonUniformPartitionEXT 58 59 62
5299 WritePackedPrimitiveIndices4x8NV 62 62
5300 FetchMicroTriangleVertexPositionNV 58 59 62 62 62 62 62
5301 FetchMicroTriangleVertexBarycentricNV 58 59 62 62 62 62 62
5302 CooperativeVectorLoadNV 58 59 62 62 6?
5303 CooperativeVectorStoreNV 62 62 62 6?
5304 HitObjectRecordFromQueryEXT 62 62 62 62 62?
5305 HitObjectRecordMissEXT 62 62 62 62 62 62 62
5306 HitObjectRecordMissMotionEXT 62 62 62 62 62 62 62 62
5307 HitObjectGetIntersectionTriangleVertexPositionsEXT 58 59 62
5308 HitObjectGetRayFlagsEXT 58 59 62
5309 HitObjectSetShaderBindingTableRecordIndexEXT 62 62
5310 HitObjectReorderExecuteShaderEXT 62 62 62? 62?
5311 HitObjectTraceReorderExecuteEXT 62 62 62 62 62 62 62 62 62 62 62 62 62? 62?
5312 HitObjectTraceMotionReorderExecuteEXT 62 62 62 62 62 62 62 62 62 62 62 62 62 62? 62?
5313 TypeHitObjectEXT 59
5314 ReorderThreadWithHintEXT 62 62
5315 ReorderThreadWithHitObjectEXT 62 62? 62?
5316 HitObjectTraceRayEXT 62 62 62 62 62 62 62 62 62 62 62 62
5317 HitObjectTraceRayMotionEXT 62 62 62 62 62 62 62 62 62 62 62 62 62
5318 HitObjectRecordEmptyEXT 62
5319 HitObjectExecuteShaderEXT 62 62
5320 HitObjectGetCurrentTimeEXT 58 59 62
5321 HitObjectGetAttributesEXT 62 62
5322 HitObjectGetHitKindEXT 58 59 62
5323 HitObjectGetPrimitiveIndexEXT 58 59 62
5324 HitObjectGetGeometryIndexEXT 58 59 62
5325 HitObjectGetInstanceIdEXT 58 59 62
5326 HitObjectGetInstanceCustomIndexEXT 58 59 62
5327 HitObjectGetObjectRayOriginEXT 58 59 62
5328 HitObjectGetObjectRayDirectionEXT 58 59 62
5329 HitObjectGetWorldRayDirectionEXT 58 59 62
5330 HitObjectGetWorldRayOriginEXT 58 59 62
5331 HitObjectGetObjectToWorldEXT 58 59 62
5332 HitObjectGetWorldToObjectEXT 58 59 62
5333 HitObjectGetRayTMaxEXT 58 59 62
5334 ReportIntersectionKHR 58 59 62 62
5335 IgnoreIntersectionNV
5336 TerminateRayNV
5337 TraceNV 62 62 62 62 62 62 62 62 62 62 62
5338 TraceMotionNV 62 62 62 62 62 62 62 62 62 62 62 62
5339 TraceRayMotionNV 62 62 62 62 62 62 62 62 62 62 62 62
5340 RayQueryGetIntersectionTriangleVertexPositionsKHR 58 59 62 62
5341 TypeAccelerationStructureKHR 59
5344 ExecuteCallableNV 62 62
5345 RayQueryGetIntersectionClusterIdNV 58 59 62 62
5346 HitObjectGetClusterIdNV 58 59 62
5347 HitObjectGetRayTMinEXT 58 59 62
5348 HitObjectGetShaderBindingTableRecordIndexEXT 58 59 62
5349 HitObjectGetShaderRecordBufferHandleEXT 58 59 62
5350 HitObjectIsEmptyEXT 58 59 62
5351 HitObjectIsHitEXT 58 59 62
5352 HitObjectIsMissEXT 58 59 62
5358 TypeCooperativeMatrixNV 59 62 61 62 62
5359 CooperativeMatrixLoadNV 58 59 62 62 62 6?
5360 CooperativeMatrixStoreNV 62 62 62 62 6?
5361 CooperativeMatrixMulAddNV 58 59 62 62 62
5362 CooperativeMatrixLengthNV 58 59 62
5363 CooperativeMatrixGetCoordinateEXT 58 59 62 62
5364 BeginInvocationInterlockEXT
5365 EndInvocationInterlockEXT
5366 CooperativeMatrixReduceEXT 58 59 62 45 62
5367 CooperativeMatrixLoadTensorNV 58 59 62 62 62 6 47
5368 CooperativeMatrixStoreTensorNV 62 62 62 6 47
5369 CooperativeMatrixPerElementOpEXT 58 59 62 62 62*
5370 TypeTensorLayoutNV 59 62 62
5371 TypeTensorViewNV 59 62 62 62*
5372 CreateTensorLayoutNV 58 59
5373 TensorLayoutSetDimensionNV 58 59 62 62*
5374 TensorLayoutSetStrideNV 58 59 62 62*
5375 TensorLayoutSliceNV 58 59 62 62*
5376 TensorLayoutSetClampValueNV 58 59 62 62
5377 CreateTensorViewNV 58 59
5378 TensorViewSetDimensionNV 58 59 62 62*
5379 TensorViewSetStrideNV 58 59 62 62*
5380 DemoteToHelperInvocation
5381 IsHelperInvocationEXT 58 59
5382 TensorViewSetClipNV 58 59 62 62 62 62 62
5384 TensorLayoutSetBlockSizeNV 58 59 62 62*
5387 TypeCooperativeVectorMatrixEXT 59 62 62 62 62
5390 CooperativeMatrixTransposeNV 58 59 62
5391 ConvertUToImageNV 58 59 62
5392 ConvertUToSamplerNV 58 59 62
5393 ConvertImageToUNV 58 59 62
5394 ConvertSamplerToUNV 58 59 62
5395 ConvertUToSampledImageNV 58 59 62
5396 ConvertSampledImageToUNV 58 59 62
5397 SamplerImageAddressingModeNV 63
5398 RawAccessChainNV 58 59 62 62 62 62 10?
5427 RayQueryGetIntersectionSpherePositionNV 58 59 62 62
5428 RayQueryGetIntersectionSphereRadiusNV 58 59 62 62
5429 RayQueryGetIntersectionLSSPositionsNV 58 59 62 62
5430 RayQueryGetIntersectionLSSRadiiNV 58 59 62 62
5431 RayQueryGetIntersectionLSSHitValueNV 58 59 62 62
5432 HitObjectGetSpherePositionNV 58 59 62
5433 HitObjectGetSphereRadiusNV 58 59 62
5434 HitObjectGetLSSPositionsNV 58 59 62
5435 HitObjectGetLSSRadiiNV 58 59 62
5436 HitObjectIsSphereHitNV 58 59 62
5437 HitObjectIsLSSHitNV 58 59 62
5438 RayQueryIsSphereHitNV 58 59 62 62
5439 RayQueryIsLSSHitNV 58 59 62 62
5450 CooperativeVectorMatrixLoadEXT 58 59 62 62 62 62
5451 CooperativeVectorMatrixMulEXT 58 59 62 62 62 42?
5452 CooperativeVectorMatrixMulAddEXT 58 59 62 62 62 62 42?
5453 CooperativeVectorOuterProductEXT 58 59 62 62
5454 CooperativeVectorMatrixAccumulateEXT 62 62 62 62?
5571 SubgroupShuffleINTEL 58 59 62 62
5572 SubgroupShuffleDownINTEL 58 59 62 62 62
5573 SubgroupShuffleUpINTEL 58 59 62 62 62
5574 SubgroupShuffleXorINTEL 58 59 62 62
5575 SubgroupBlockReadINTEL 58 59 62
5576 SubgroupBlockWriteINTEL 62 62
5577 SubgroupImageBlockReadINTEL 58 59 62 62
5578 SubgroupImageBlockWriteINTEL 62 62 62
5580 SubgroupImageMediaBlockReadINTEL 58 59 62 62 62 62
5581 SubgroupImageMediaBlockWriteINTEL 62 62 62 62 62
5585 UCountLeadingZerosINTEL 58 59 62
5586 UCountTrailingZerosINTEL 58 59 62
5587 AbsISubINTEL 58 59 62 62
5588 AbsUSubINTEL 58 59 62 62
5589 IAddSatINTEL 58 59 62 62
5590 UAddSatINTEL 58 59 62 62
5591 IAverageINTEL 58 59 62 62
5592 UAverageINTEL 58 59 62 62
5593 IAverageRoundedINTEL 58 59 62 62
5594 UAverageRoundedINTEL 58 59 62 62
5595 ISubSatINTEL 58 59 62 62
5596 USubSatINTEL 58 59 62 62
5597 IMul32x16INTEL 58 59 62 62
5598 UMul32x16INTEL 58 59 62 62
5600 ConstantFunctionPointerINTEL 58 59 62
5601 FunctionPointerCallINTEL 58 59 62*
5609 AsmTargetINTEL 59 64
5610 AsmINTEL 58 59 62 62 64 64
5611 AsmCallINTEL 58 59 62 62*
5614 AtomicFMinEXT 58 59 62 61 60 62
5615 AtomicFMaxEXT 58 59 62 61 60 62
5630 AssumeTrueKHR 62
5631 ExpectKHR 58 59 62 62
5632 DecorateString 62 32
5633 MemberDecorateString 62 63 32
5699 VmeImageINTEL 58 59 62 62
5700 TypeVmeImageINTEL 59 62
5701 TypeAvcImePayloadINTEL 59
5702 TypeAvcRefPayloadINTEL 59
5703 TypeAvcSicPayloadINTEL 59
5704 TypeAvcMcePayloadINTEL 59
5705 TypeAvcMceResultINTEL 59
5706 TypeAvcImeResultINTEL 59
5707 TypeAvcImeResultSingleReferenceStreamoutINTEL 59
5708 TypeAvcImeResultDualReferenceStreamoutINTEL 59
5709 TypeAvcImeSingleReferenceStreaminINTEL 59
5710 TypeAvcImeDualReferenceStreaminINTEL 59
5711 TypeAvcRefResultINTEL 59
5712 TypeAvcSicResultINTEL 59
5713 SubgroupAvcMceGetDefaultInterBaseMultiReferencePenaltyINTEL 58 59 62 62
5714 SubgroupAvcMceSetInterBaseMultiReferencePenaltyINTEL 58 59 62 62
5715 SubgroupAvcMceGetDefaultInterShapePenaltyINTEL 58 59 62 62
5716 SubgroupAvcMceSetInterShapePenaltyINTEL 58 59 62 62
5717 SubgroupAvcMceGetDefaultInterDirectionPenaltyINTEL 58 59 62 62
5718 SubgroupAvcMceSetInterDirectionPenaltyINTEL 58 59 62 62
5719 SubgroupAvcMceGetDefaultIntraLumaShapePenaltyINTEL 58 59 62 62
5720 SubgroupAvcMceGetDefaultInterMotionVectorCostTableINTEL 58 59 62 62
5721 SubgroupAvcMceGetDefaultHighPenaltyCostTableINTEL 58 59
5722 SubgroupAvcMceGetDefaultMediumPenaltyCostTableINTEL 58 59
5723 SubgroupAvcMceGetDefaultLowPenaltyCostTableINTEL 58 59
5724 SubgroupAvcMceSetMotionVectorCostFunctionINTEL 58 59 62 62 62 62
5725 SubgroupAvcMceGetDefaultIntraLumaModePenaltyINTEL 58 59 62 62
5726 SubgroupAvcMceGetDefaultNonDcLumaIntraPenaltyINTEL 58 59
5727 SubgroupAvcMceGetDefaultIntraChromaModeBasePenaltyINTEL 58 59
5728 SubgroupAvcMceSetAcOnlyHaarINTEL 58 59 62
5729 SubgroupAvcMceSetSourceInterlacedFieldPolarityINTEL 58 59 62 62
5730 SubgroupAvcMceSetSingleReferenceInterlacedFieldPolarityINTEL 58 59 62 62
5731 SubgroupAvcMceSetDualReferenceInterlacedFieldPolaritiesINTEL 58 59 62 62 62
5732 SubgroupAvcMceConvertToImePayloadINTEL 58 59 62
5733 SubgroupAvcMceConvertToImeResultINTEL 58 59 62
5734 SubgroupAvcMceConvertToRefPayloadINTEL 58 59 62
5735 SubgroupAvcMceConvertToRefResultINTEL 58 59 62
5736 SubgroupAvcMceConvertToSicPayloadINTEL 58 59 62
5737 SubgroupAvcMceConvertToSicResultINTEL 58 59 62
5738 SubgroupAvcMceGetMotionVectorsINTEL 58 59 62
5739 SubgroupAvcMceGetInterDistortionsINTEL 58 59 62
5740 SubgroupAvcMceGetBestInterDistortionsINTEL 58 59 62
5741 SubgroupAvcMceGetInterMajorShapeINTEL 58 59 62
5742 SubgroupAvcMceGetInterMinorShapeINTEL 58 59 62
5743 SubgroupAvcMceGetInterDirectionsINTEL 58 59 62
5744 SubgroupAvcMceGetInterMotionVectorCountINTEL 58 59 62
5745 SubgroupAvcMceGetInterReferenceIdsINTEL 58 59 62
5746 SubgroupAvcMceGetInterReferenceInterlacedFieldPolaritiesINTEL 58 59 62 62 62
5747 SubgroupAvcImeInitializeINTEL 58 59 62 62 62
5748 SubgroupAvcImeSetSingleReferenceINTEL 58 59 62 62 62
5749 SubgroupAvcImeSetDualReferenceINTEL 58 59 62 62 62 62
5750 SubgroupAvcImeRefWindowSizeINTEL 58 59 62 62
5751 SubgroupAvcImeAdjustRefOffsetINTEL 58 59 62 62 62 62
5752 SubgroupAvcImeConvertToMcePayloadINTEL 58 59 62
5753 SubgroupAvcImeSetMaxMotionVectorCountINTEL 58 59 62 62
5754 SubgroupAvcImeSetUnidirectionalMixDisableINTEL 58 59 62
5755 SubgroupAvcImeSetEarlySearchTerminationThresholdINTEL 58 59 62 62
5756 SubgroupAvcImeSetWeightedSadINTEL 58 59 62 62
5757 SubgroupAvcImeEvaluateWithSingleReferenceINTEL 58 59 62 62 62
5758 SubgroupAvcImeEvaluateWithDualReferenceINTEL 58 59 62 62 62 62
5759 SubgroupAvcImeEvaluateWithSingleReferenceStreaminINTEL 58 59 62 62 62 62
5760 SubgroupAvcImeEvaluateWithDualReferenceStreaminINTEL 58 59 62 62 62 62 62
5761 SubgroupAvcImeEvaluateWithSingleReferenceStreamoutINTEL 58 59 62 62 62
5762 SubgroupAvcImeEvaluateWithDualReferenceStreamoutINTEL 58 59 62 62 62 62
5763 SubgroupAvcImeEvaluateWithSingleReferenceStreaminoutINTEL 58 59 62 62 62 62
5764 SubgroupAvcImeEvaluateWithDualReferenceStreaminoutINTEL 58 59 62 62 62 62 62
5765 SubgroupAvcImeConvertToMceResultINTEL 58 59 62
5766 SubgroupAvcImeGetSingleReferenceStreaminINTEL 58 59 62
5767 SubgroupAvcImeGetDualReferenceStreaminINTEL 58 59 62
5768 SubgroupAvcImeStripSingleReferenceStreamoutINTEL 58 59 62
5769 SubgroupAvcImeStripDualReferenceStreamoutINTEL 58 59 62
5770 SubgroupAvcImeGetStreamoutSingleReferenceMajorShapeMotionVectorsINTEL 58 59 62 62
5771 SubgroupAvcImeGetStreamoutSingleReferenceMajorShapeDistortionsINTEL 58 59 62 62
5772 SubgroupAvcImeGetStreamoutSingleReferenceMajorShapeReferenceIdsINTEL 58 59 62 62
5773 SubgroupAvcImeGetStreamoutDualReferenceMajorShapeMotionVectorsINTEL 58 59 62 62 62
5774 SubgroupAvcImeGetStreamoutDualReferenceMajorShapeDistortionsINTEL 58 59 62 62 62
5775 SubgroupAvcImeGetStreamoutDualReferenceMajorShapeReferenceIdsINTEL 58 59 62 62 62
5776 SubgroupAvcImeGetBorderReachedINTEL 58 59 62 62
5777 SubgroupAvcImeGetTruncatedSearchIndicationINTEL 58 59 62
5778 SubgroupAvcImeGetUnidirectionalEarlySearchTerminationINTEL 58 59 62
5779 SubgroupAvcImeGetWeightingPatternMinimumMotionVectorINTEL 58 59 62
5780 SubgroupAvcImeGetWeightingPatternMinimumDistortionINTEL 58 59 62
5781 SubgroupAvcFmeInitializeINTEL 58 59 62 62 62 62 62 62 62
5782 SubgroupAvcBmeInitializeINTEL 58 59 62 62 62 62 62 62 62 62
5783 SubgroupAvcRefConvertToMcePayloadINTEL 58 59 62
5784 SubgroupAvcRefSetBidirectionalMixDisableINTEL 58 59 62
5785 SubgroupAvcRefSetBilinearFilterEnableINTEL 58 59 62
5786 SubgroupAvcRefEvaluateWithSingleReferenceINTEL 58 59 62 62 62
5787 SubgroupAvcRefEvaluateWithDualReferenceINTEL 58 59 62 62 62 62
5788 SubgroupAvcRefEvaluateWithMultiReferenceINTEL 58 59 62 62 62
5789 SubgroupAvcRefEvaluateWithMultiReferenceInterlacedINTEL 58 59 62 62 62 62
5790 SubgroupAvcRefConvertToMceResultINTEL 58 59 62
5791 SubgroupAvcSicInitializeINTEL 58 59 62
5792 SubgroupAvcSicConfigureSkcINTEL 58 59 62 62 62 62 62 62
5793 SubgroupAvcSicConfigureIpeLumaINTEL 58 59 62 62 62 62 62 62 62 62
5794 SubgroupAvcSicConfigureIpeLumaChromaINTEL 58 59 62 62 62 62 62 62 62 62 62 62 62
5795 SubgroupAvcSicGetMotionVectorMaskINTEL 58 59 62 62
5796 SubgroupAvcSicConvertToMcePayloadINTEL 58 59 62
5797 SubgroupAvcSicSetIntraLumaShapePenaltyINTEL 58 59 62 62
5798 SubgroupAvcSicSetIntraLumaModeCostFunctionINTEL 58 59 62 62 62 62
5799 SubgroupAvcSicSetIntraChromaModeCostFunctionINTEL 58 59 62 62
5800 SubgroupAvcSicSetBilinearFilterEnableINTEL 58 59 62
5801 SubgroupAvcSicSetSkcForwardTransformEnableINTEL 58 59 62 62
5802 SubgroupAvcSicSetBlockBasedRawSkipSadINTEL 58 59 62 62
5803 SubgroupAvcSicEvaluateIpeINTEL 58 59 62 62
5804 SubgroupAvcSicEvaluateWithSingleReferenceINTEL 58 59 62 62 62
5805 SubgroupAvcSicEvaluateWithDualReferenceINTEL 58 59 62 62 62 62
5806 SubgroupAvcSicEvaluateWithMultiReferenceINTEL 58 59 62 62 62
5807 SubgroupAvcSicEvaluateWithMultiReferenceInterlacedINTEL 58 59 62 62 62 62
5808 SubgroupAvcSicConvertToMceResultINTEL 58 59 62
5809 SubgroupAvcSicGetIpeLumaShapeINTEL 58 59 62
5810 SubgroupAvcSicGetBestIpeLumaDistortionINTEL 58 59 62
5811 SubgroupAvcSicGetBestIpeChromaDistortionINTEL 58 59 62
5812 SubgroupAvcSicGetPackedIpeLumaModesINTEL 58 59 62
5813 SubgroupAvcSicGetIpeChromaModeINTEL 58 59 62
5814 SubgroupAvcSicGetPackedSkcLumaCountThresholdINTEL 58 59 62
5815 SubgroupAvcSicGetPackedSkcLumaSumThresholdINTEL 58 59 62
5816 SubgroupAvcSicGetInterRawSadsINTEL 58 59 62
5818 VariableLengthArrayINTEL 58 59 62
5819 SaveMemoryINTEL 58 59
5820 RestoreMemoryINTEL 62
5840 ArbitraryFloatSinCosPiALTERA 58 59 62 63 63 63 63 63
5841 ArbitraryFloatCastALTERA 58 59 62 63 63 63 63 63
5842 ArbitraryFloatCastFromIntALTERA 58 59 62 63 63 63 63 63
5843 ArbitraryFloatCastToIntALTERA 58 59 62 63 63 63 63 63
5846 ArbitraryFloatAddALTERA 58 59 62 63 62 63 63 63 63 63
5847 ArbitraryFloatSubALTERA 58 59 62 63 62 63 63 63 63 63
5848 ArbitraryFloatMulALTERA 58 59 62 63 62 63 63 63 63 63
5849 ArbitraryFloatDivALTERA 58 59 62 63 62 63 63 63 63 63
5850 ArbitraryFloatGTALTERA 58 59 62 63 62 63
5851 ArbitraryFloatGEALTERA 58 59 62 63 62 63
5852 ArbitraryFloatLTALTERA 58 59 62 63 62 63
5853 ArbitraryFloatLEALTERA 58 59 62 63 62 63
5854 ArbitraryFloatEQALTERA 58 59 62 63 62 63
5855 ArbitraryFloatRecipALTERA 58 59 62 63 63 63 63 63
5856 ArbitraryFloatRSqrtALTERA 58 59 62 63 63 63 63 63
5857 ArbitraryFloatCbrtALTERA 58 59 62 63 63 63 63 63
5858 ArbitraryFloatHypotALTERA 58 59 62 63 62 63 63 63 63 63
5859 ArbitraryFloatSqrtALTERA 58 59 62 63 63 63 63 63
5860 ArbitraryFloatLogINTEL 58 59 62 63 63 63 63 63
5861 ArbitraryFloatLog2INTEL 58 59 62 63 63 63 63 63
5862 ArbitraryFloatLog10INTEL 58 59 62 63 63 63 63 63
5863 ArbitraryFloatLog1pINTEL 58 59 62 63 63 63 63 63
5864 ArbitraryFloatExpINTEL 58 59 62 63 63 63 63 63
5865 ArbitraryFloatExp2INTEL 58 59 62 63 63 63 63 63
5866 ArbitraryFloatExp10INTEL 58 59 62 63 63 63 63 63
5867 ArbitraryFloatExpm1INTEL 58 59 62 63 63 63 63 63
5868 ArbitraryFloatSinINTEL 58 59 62 63 63 63 63 63
5869 ArbitraryFloatCosINTEL 58 59 62 63 63 63 63 63
5870 ArbitraryFloatSinCosINTEL 58 59 62 63 63 63 63 63
5871 ArbitraryFloatSinPiINTEL 58 59 62 63 63 63 63 63
5872 ArbitraryFloatCosPiINTEL 58 59 62 63 63 63 63 63
5873 ArbitraryFloatASinINTEL 58 59 62 63 63 63 63 63
5874 ArbitraryFloatASinPiINTEL 58 59 62 63 63 63 63 63
5875 ArbitraryFloatACosINTEL 58 59 62 63 63 63 63 63
5876 ArbitraryFloatACosPiINTEL 58 59 62 63 63 63 63 63
5877 ArbitraryFloatATanINTEL 58 59 62 63 63 63 63 63
5878 ArbitraryFloatATanPiINTEL 58 59 62 63 63 63 63 63
5879 ArbitraryFloatATan2INTEL 58 59 62 63 62 63 63 63 63 63
5880 ArbitraryFloatPowINTEL 58 59 62 63 62 63 63 63 63 63
5881 ArbitraryFloatPowRINTEL 58 59 62 63 62 63 63 63 63 63
5882 ArbitraryFloatPowNINTEL 58 59 62 63 62 63 63 63 63 63
5887 LoopControlINTEL 63*
5911 AliasDomainDeclINTEL 59
5912 AliasScopeDeclINTEL 59 62
5913 AliasScopeListDeclINTEL 59 62*
5923 FixedSqrtALTERA 58 59 62 63 63 63 63 63
5924 FixedRecipALTERA 58 59 62 63 63 63 63 63
5925 FixedRsqrtALTERA 58 59 62 63 63 63 63 63
5926 FixedSinALTERA 58 59 62 63 63 63 63 63
5927 FixedCosALTERA 58 59 62 63 63 63 63 63
5928 FixedSinCosALTERA 58 59 62 63 63 63 63 63
5929 FixedSinPiALTERA 58 59 62 63 63 63 63 63
5930 FixedCosPiALTERA 58 59 62 63 63 63 63 63
5931 FixedSinCosPiALTERA 58 59 62 63 63 63 63 63
5932 FixedLogALTERA 58 59 62 63 63 63 63 63
5933 FixedExpALTERA 58 59 62 63 63 63 63 63
5934 PtrCastToCrossWorkgroupALTERA 58 59 62
5938 CrossWorkgroupCastToPtrALTERA 58 59 62
5946 ReadPipeBlockingALTERA 62 62 62 62
5947 WritePipeBlockingALTERA 62 62 62 62
5949 FPGARegALTERA 58 59 62
6016 RayQueryGetRayTMinKHR 58 59 62
6017 RayQueryGetRayFlagsKHR 58 59 62
6018 RayQueryGetIntersectionTKHR 58 59 62 62
6019 RayQueryGetIntersectionInstanceCustomIndexKHR 58 59 62 62
6020 RayQueryGetIntersectionInstanceIdKHR 58 59 62 62
6021 RayQueryGetIntersectionInstanceShaderBindingTableRecordOffsetKHR 58 59 62 62
6022 RayQueryGetIntersectionGeometryIndexKHR 58 59 62 62
6023 RayQueryGetIntersectionPrimitiveIndexKHR 58 59 62 62
6024 RayQueryGetIntersectionBarycentricsKHR 58 59 62 62
6025 RayQueryGetIntersectionFrontFaceKHR 58 59 62 62
6026 RayQueryGetIntersectionCandidateAABBOpaqueKHR 58 59 62
6027 RayQueryGetIntersectionObjectRayDirectionKHR 58 59 62 62
6028 RayQueryGetIntersectionObjectRayOriginKHR 58 59 62 62
6029 RayQueryGetWorldRayDirectionKHR 58 59 62
6030 RayQueryGetWorldRayOriginKHR 58 59 62
6031 RayQueryGetIntersectionObjectToWorldKHR 58 59 62 62
6032 RayQueryGetIntersectionWorldToObjectKHR 58 59 62 62
6035 AtomicFAddEXT 58 59 62 61 60 62
6086 TypeBufferSurfaceINTEL 59 29
6090 TypeStructContinuedINTEL 62*
6091 ConstantCompositeContinuedINTEL 62*
6092 SpecConstantCompositeContinuedINTEL 62*
6096 CompositeConstructContinuedINTEL 62*
6116 ConvertFToBF16INTEL 58 59 62
6117 ConvertBF16ToFINTEL 58 59 62
6142 ControlBarrierArriveEXT 61 61 60
6143 ControlBarrierWaitEXT 61 61 60
6145 ArithmeticFenceEXT 58 59 62
6163 TaskSequenceCreateALTERA 58 59 62 63 63 63 63
6164 TaskSequenceAsyncALTERA 62 62*
6165 TaskSequenceGetALTERA 58 59 62
6166 TaskSequenceReleaseALTERA 62
6199 TypeTaskSequenceALTERA 59
6208 SubgroupBitcastShuffleINTEL 58 59 62
6217 StochasticRoundFToFINTEL 58 59 62 62 62?
6219 ClampStochasticRoundFToSINTEL 58 59 62 62 62?
6221 SubgroupBlockPrefetchINTEL 62 62 6?
6231 Subgroup2DBlockLoadINTEL 62 62 62 62 62 62 62 62 62 62
6232 Subgroup2DBlockLoadTransformINTEL 62 62 62 62 62 62 62 62 62 62
6233 Subgroup2DBlockLoadTransposeINTEL 62 62 62 62 62 62 62 62 62 62
6234 Subgroup2DBlockPrefetchINTEL 62 62 62 62 62 62 62 62 62
6235 Subgroup2DBlockStoreINTEL 62 62 62 62 62 62 62 62 62 62
6237 SubgroupMatrixMultiplyAccumulateINTEL 58 59 62 62 62 62 52?
6242 BitwiseFunctionINTEL 58 59 62 62 62 62
6244 UntypedVariableLengthArrayINTEL 58 59 62 62
6248 ConditionalExtensionINTEL 62 64
6249 ConditionalEntryPointINTEL 62 12 62 64 62*
6250 ConditionalCapabilityINTEL 62 37
6251 SpecConstantTargetINTEL 58 59 63 63*
6252 SpecConstantArchitectureINTEL 58 59 63 63 63 63
6253 SpecConstantCapabilitiesINTEL 58 59 37*
6254 ConditionalCopyObjectINTEL 58 59 62*
6258 PredicatedLoadINTEL 58 59 62 62 62 6?
6259 PredicatedStoreINTEL 62 62 62 6?
6267 PauseINTEL 62
6401 GroupIMulKHR 58 59 61 35 62
6402 GroupFMulKHR 58 59 61 35 62
6403 GroupBitwiseAndKHR 58 59 61 35 62
6404 GroupBitwiseOrKHR 58 59 61 35 62
6405 GroupBitwiseXorKHR 58 59 61 35 62
6406 GroupLogicalAndKHR 58 59 61 35 62
6407 GroupLogicalOrKHR 58 59 61 35 62
6408 GroupLogicalXorKHR 58 59 61 35 62
6424 ClampConvertFToSINTEL 58 59 62
6426 RoundFToTF32INTEL 58 59 62
6428 MaskedGatherINTEL 58 59 62 63 62 62
6429 MaskedScatterINTEL 62 62 63 62
6529 ConvertHandleToImageINTEL 58 59 62
6530 ConvertHandleToSamplerINTEL 58 59 62
6531 ConvertHandleToSampledImageINTEL 58 59 62
6916 FDot2MixAcc32VALVE 58 59 62 62 62
6917 FDot2MixAcc16VALVE 58 59 62 62 62
6918 FDot4MixAcc32VALVE 58 59 62 62 62`;
export const KINDS = `ImageOperands B 0=None 1=Bias:62 2=Lod:62 4=Grad:62:62 8=ConstOffset:62 16=Offset:62 32=ConstOffsets:62 64=Sample:62 128=MinLod:62 256=MakeTexelAvailable:61 512=MakeTexelVisible:61 1024=NonPrivateTexel 2048=VolatileTexel 4096=SignExtend 8192=ZeroExtend 16384=Nontemporal 65536=Offsets:62
FPFastMathMode B 0=None 1=NotNaN 2=NotInf 4=NSZ 8=AllowRecip 16=Fast 65536=AllowContract 131072=AllowReassoc 262144=AllowTransform
SelectionControl B 0=None 1=Flatten 2=DontFlatten
LoopControl B 0=None 1=Unroll 2=DontUnroll 4=DependencyInfinite 8=DependencyLength:63 16=MinIterations:63 32=MaxIterations:63 64=IterationMultiple:63 128=PeelCount:63 256=PartialCount:63 65536=InitiationIntervalALTERA:63 131072=MaxConcurrencyALTERA:63 262144=DependencyArrayALTERA:63 524288=PipelineEnableALTERA:63 1048576=LoopCoalesceALTERA:63 2097152=MaxInterleavingALTERA:63 4194304=SpeculatedIterationsALTERA:63 8388608=NoFusionALTERA 16777216=LoopCountALTERA:63 33554432=MaxReinvocationDelayALTERA:63 268435456=MultipleWaitQueuesQCOM:63
FunctionControl B 0=None 1=Inline 2=DontInline 4=Pure 8=Const 65536=OptNoneEXT
MemorySemantics B 0=Relaxed 2=Acquire 4=Release 8=AcquireRelease 16=SequentiallyConsistent 64=UniformMemory 128=SubgroupMemory 256=WorkgroupMemory 512=CrossWorkgroupMemory 1024=AtomicCounterMemory 2048=ImageMemory 4096=OutputMemory 8192=MakeAvailable 16384=MakeVisible 32768=Volatile
MemoryAccess B 0=None 1=Volatile 2=Aligned:63 4=Nontemporal 8=MakePointerAvailable:61 16=MakePointerVisible:61 32=NonPrivatePointer 65536=AliasScopeINTELMask:62 131072=NoAliasINTELMask:62
KernelProfilingInfo B 0=None 1=CmdExecTime
RayFlags B 0=NoneKHR 1=OpaqueKHR 2=NoOpaqueKHR 4=TerminateOnFirstHitKHR 8=SkipClosestHitShaderKHR 16=CullBackFacingTrianglesKHR 32=CullFrontFacingTrianglesKHR 64=CullOpaqueKHR 128=CullNoOpaqueKHR 256=SkipTrianglesKHR 512=SkipAABBsKHR 1024=ForceOpacityMicromap2StateKHR
FragmentShadingRate B 1=Vertical2Pixels 2=Vertical4Pixels 4=Horizontal2Pixels 8=Horizontal4Pixels
RawAccessChainOperands B 0=None 1=RobustnessPerComponentNV 2=RobustnessPerElementNV
SourceLanguage V 0=Unknown 1=ESSL 2=GLSL 3=OpenCL_C 4=OpenCL_CPP 5=HLSL 6=CPP_for_OpenCL 7=SYCL 8=HERO_C 9=NZSL 10=WGSL 11=Slang 12=Zig 13=Rust 14=Pred 15=ApilaJai
ExecutionModel V 0=Vertex 1=TessellationControl 2=TessellationEvaluation 3=Geometry 4=Fragment 5=GLCompute 6=Kernel 5267=TaskNV 5268=MeshNV 5313=RayGenerationKHR 5314=IntersectionKHR 5315=AnyHitKHR 5316=ClosestHitKHR 5317=MissKHR 5318=CallableKHR 5364=TaskEXT 5365=MeshEXT
AddressingModel V 0=Logical 1=Physical32 2=Physical64 5348=PhysicalStorageBuffer64
MemoryModel V 0=Simple 1=GLSL450 2=OpenCL 3=Vulkan
ExecutionMode V 0=Invocations:63 1=SpacingEqual 2=SpacingFractionalEven 3=SpacingFractionalOdd 4=VertexOrderCw 5=VertexOrderCcw 6=PixelCenterInteger 7=OriginUpperLeft 8=OriginLowerLeft 9=EarlyFragmentTests 10=PointMode 11=Xfb 12=DepthReplacing 14=DepthGreater 15=DepthLess 16=DepthUnchanged 17=LocalSize:63:63:63 18=LocalSizeHint:63:63:63 19=InputPoints 20=InputLines 21=InputLinesAdjacency 22=Triangles 23=InputTrianglesAdjacency 24=Quads 25=Isolines 26=OutputVertices:63 27=OutputPoints 28=OutputLineStrip 29=OutputTriangleStrip 30=VecTypeHint:63 31=ContractionOff 33=Initializer 34=Finalizer 35=SubgroupSize:63 36=SubgroupsPerWorkgroup:63 37=SubgroupsPerWorkgroupId:62 38=LocalSizeId:62:62:62 39=LocalSizeHintId:62:62:62 4169=NonCoherentColorAttachmentReadEXT 4170=NonCoherentDepthAttachmentReadEXT 4171=NonCoherentStencilAttachmentReadEXT 4421=SubgroupUniformControlFlowKHR 4446=PostDepthCoverage 4459=DenormPreserve:63 4460=DenormFlushToZero:63 4461=SignedZeroInfNanPreserve:63 4462=RoundingModeRTE:63 4463=RoundingModeRTZ:63 4489=NonCoherentTileAttachmentReadQCOM 4490=TileShadingRateQCOM:63:63:63 4507=SubgroupSizeHalfQCOM 4508=SubgroupSizeFullQCOM 5017=EarlyAndLateFragmentTestsAMD 5027=StencilRefReplacingEXT 5069=CoalescingAMDX 5070=IsApiEntryAMDX:62 5071=MaxNodeRecursionAMDX:62 5072=StaticNumWorkgroupsAMDX:62:62:62 5073=ShaderIndexAMDX:62 5077=MaxNumWorkgroupsAMDX:62:62:62 5079=StencilRefUnchangedFrontAMD 5080=StencilRefGreaterFrontAMD 5081=StencilRefLessFrontAMD 5082=StencilRefUnchangedBackAMD 5083=StencilRefGreaterBackAMD 5084=StencilRefLessBackAMD 5088=QuadDerivativesKHR 5089=RequireFullQuadsKHR 5102=SharesInputWithAMDX:62:62 5157=ArithmeticPoisonKHR 5269=OutputLinesEXT 5270=OutputPrimitivesEXT:63 5289=DerivativeGroupQuadsKHR 5290=DerivativeGroupLinearKHR 5298=OutputTrianglesEXT 5366=PixelInterlockOrderedEXT 5367=PixelInterlockUnorderedEXT 5368=SampleInterlockOrderedEXT 5369=SampleInterlockUnorderedEXT 5370=ShadingRateInterlockOrderedEXT 5371=ShadingRateInterlockUnorderedEXT 5427=Shader64BitIndexingEXT 5452=EarlyAndLateFragmentTestsEXT 5618=SharedLocalMemorySizeINTEL:63 5620=RoundingModeRTPINTEL:63 5621=RoundingModeRTNINTEL:63 5622=FloatingPointModeALTINTEL:63 5623=FloatingPointModeIEEEINTEL:63 5893=MaxWorkgroupSizeINTEL:63:63:63 5894=MaxWorkDimINTEL:63 5895=NoGlobalOffsetINTEL 5896=NumSIMDWorkitemsINTEL:63 5903=SchedulerTargetFmaxMhzINTEL:63 6023=MaximallyReconvergesKHR 6028=FPFastMathDefault:62:62 6031=OpacityMicromapIdKHR:62 6154=StreamingInterfaceINTEL:63 6160=RegisterMapInterfaceINTEL:63 6417=NamedBarrierCountINTEL:63 6461=MaximumRegistersINTEL:63 6462=MaximumRegistersIdINTEL:62 6463=NamedMaximumRegistersINTEL:51
StorageClass V 0=UniformConstant 1=Input 2=Uniform 3=Output 4=Workgroup 5=CrossWorkgroup 6=Private 7=Function 8=Generic 9=PushConstant 10=AtomicCounter 11=Image 12=StorageBuffer 4172=TileImageEXT 4491=TileAttachmentQCOM 5068=NodePayloadAMDX 5328=CallableDataKHR 5329=IncomingCallableDataKHR 5338=RayPayloadKHR 5339=HitAttributeKHR 5342=IncomingRayPayloadKHR 5343=ShaderRecordBufferKHR 5349=PhysicalStorageBuffer 5385=HitObjectAttributeNV 5402=TaskPayloadWorkgroupEXT 5411=HitObjectAttributeEXT 5605=CodeSectionINTEL 5936=DeviceOnlyALTERA 5937=HostOnlyALTERA
Dim V 0=1D 1=2D 2=3D 3=Cube 4=Rect 5=Buffer 6=SubpassData 4173=TileImageDataEXT
SamplerAddressingMode V 0=None 1=ClampToEdge 2=Clamp 3=Repeat 4=RepeatMirrored
SamplerFilterMode V 0=Nearest 1=Linear
ImageFormat V 0=Unknown 1=Rgba32f 2=Rgba16f 3=R32f 4=Rgba8 5=Rgba8Snorm 6=Rg32f 7=Rg16f 8=R11fG11fB10f 9=R16f 10=Rgba16 11=Rgb10A2 12=Rg16 13=Rg8 14=R16 15=R8 16=Rgba16Snorm 17=Rg16Snorm 18=Rg8Snorm 19=R16Snorm 20=R8Snorm 21=Rgba32i 22=Rgba16i 23=Rgba8i 24=R32i 25=Rg32i 26=Rg16i 27=Rg8i 28=R16i 29=R8i 30=Rgba32ui 31=Rgba16ui 32=Rgba8ui 33=R32ui 34=Rgb10a2ui 35=Rg32ui 36=Rg16ui 37=Rg8ui 38=R16ui 39=R8ui 40=R64ui 41=R64i 4510=NV12QCOM 4511=NV12YQCOM 4512=NV12UVQCOM 4513=P010QCOM 4514=P010YQCOM 4515=P010UVQCOM 4516=TP10QCOM 4517=TP10YQCOM 4518=TP10UVQCOM 4519=UNORM_MIPI10QCOM 4520=UNORM_MIPI12QCOM 4521=UNSIGNED_MIPI10QCOM 4522=UNSIGNED_MIPI12QCOM 4523=CompressedRGBAQCOM 4524=CompressedRGBxQCOM 4525=CompressedNV12QCOM 4526=CompressedNV12YQCOM 4527=CompressedNV12UVQCOM 4528=CompressedP010QCOM 4529=CompressedP010YQCOM 4530=CompressedP010UVQCOM 4531=CompressedTP10QCOM 4532=CompressedTP10YQCOM 4533=CompressedTP10UVQCOM 4534=CompressedNV124RQCOM 4535=CompressedNV124RYQCOM 4536=CompressedNV124RUVQCOM
ImageChannelOrder V 0=R 1=A 2=RG 3=RA 4=RGB 5=RGBA 6=BGRA 7=ARGB 8=Intensity 9=Luminance 10=Rx 11=RGx 12=RGBx 13=Depth 14=DepthStencil 15=sRGB 16=sRGBx 17=sRGBA 18=sBGRA 19=ABGR
ImageChannelDataType V 0=SnormInt8 1=SnormInt16 2=UnormInt8 3=UnormInt16 4=UnormShort565 5=UnormShort555 6=UnormInt101010 7=SignedInt8 8=SignedInt16 9=SignedInt32 10=UnsignedInt8 11=UnsignedInt16 12=UnsignedInt32 13=HalfFloat 14=Float 15=UnormInt24 16=UnormInt101010_2 17=UnormInt10X6EXT 19=UnsignedIntRaw10EXT 20=UnsignedIntRaw12EXT 21=UnormInt2_101010EXT 22=UnsignedInt10X6EXT 23=UnsignedInt12X4EXT 24=UnsignedInt14X2EXT 25=UnormInt12X4EXT 26=UnormInt14X2EXT
FPRoundingMode V 0=RTE 1=RTZ 2=RTP 3=RTN
FPDenormMode V 0=Preserve 1=FlushToZero
QuantizationModes V 0=TRN 1=TRN_ZERO 2=RND 3=RND_ZERO 4=RND_INF 5=RND_MIN_INF 6=RND_CONV 7=RND_CONV_ODD
FPOperationMode V 0=IEEE 1=ALT
OverflowModes V 0=WRAP 1=SAT 2=SAT_ZERO 3=SAT_SYM
LinkageType V 0=Export 1=Import 2=LinkOnceODR 3=WeakAMD
AccessQualifier V 0=ReadOnly 1=WriteOnly 2=ReadWrite
HostAccessQualifier V 0=NoneINTEL 1=ReadINTEL 2=WriteINTEL 3=ReadWriteINTEL
FunctionParameterAttribute V 0=Zext 1=Sext 2=ByVal 3=Sret 4=NoAlias 5=NoCapture 6=NoWrite 7=NoReadWrite 5940=RuntimeAlignedALTERA
Decoration V 0=RelaxedPrecision 1=SpecId:63 2=Block 3=BufferBlock 4=RowMajor 5=ColMajor 6=ArrayStride:63 7=MatrixStride:63 8=GLSLShared 9=GLSLPacked 10=CPacked 11=BuiltIn:33 13=NoPerspective 14=Flat 15=Patch 16=Centroid 17=Sample 18=Invariant 19=Restrict 20=Aliased 21=Volatile 22=Constant 23=Coherent 24=NonWritable 25=NonReadable 26=Uniform 27=UniformId:61 28=SaturatedConversion 29=Stream:63 30=Location:63 31=Component:63 32=Index:63 33=Binding:63 34=DescriptorSet:63 35=Offset:63 36=XfbBuffer:63 37=XfbStride:63 38=FuncParamAttr:31 39=FPRoundingMode:23 40=FPFastMathMode:1 41=LinkageAttributes:64:28 42=NoContraction 43=InputAttachmentIndex:63 44=Alignment:63 45=MaxByteOffset:63 46=AlignmentId:62 47=MaxByteOffsetId:62 4216=SaturatedToLargestFloat8NormalConversionEXT 4469=NoSignedWrap 4470=NoUnsignedWrap 4487=WeightTextureQCOM 4488=BlockMatchTextureQCOM 4499=BlockMatchSamplerQCOM 4999=ExplicitInterpAMD 5019=NodeSharesPayloadLimitsWithAMDX:62 5020=NodeMaxPayloadsAMDX:62 5078=TrackFinishWritingAMDX 5091=PayloadNodeNameAMDX:62 5098=PayloadNodeBaseIndexAMDX:62 5099=PayloadNodeSparseArrayAMDX 5100=PayloadNodeArraySizeAMDX:62 5105=PayloadDispatchIndirectAMDX 5124=ArrayStrideIdEXT:62 5125=OffsetIdEXT:62 5145=UTFEncodedKHR 5248=OverrideCoverageNV 5250=PassthroughNV 5252=ViewportRelativeNV 5256=SecondaryViewportRelativeNV:63 5271=PerPrimitiveEXT 5272=PerViewNV 5273=PerTaskNV 5285=PerVertexKHR 5300=NonUniform 5355=RestrictPointer 5356=AliasedPointer 5358=MemberOffsetNV:63 5386=HitObjectShaderRecordBufferNV 5389=HitObjectShaderRecordBufferEXT 5397=BankNV:63 5398=BindlessSamplerNV 5399=BindlessImageNV 5400=BoundSamplerNV 5401=BoundImageNV 5440=CooperativeMatrixTransposeEXT 5599=SIMTCallINTEL:63 5602=ReferencedIndirectlyINTEL 5607=ClobberINTEL:64 5608=SideEffectsINTEL 5624=VectorComputeVariableINTEL 5625=FuncParamIOKindINTEL:63 5626=VectorComputeFunctionINTEL 5627=StackCallINTEL 5628=GlobalVariableOffsetINTEL:63 5634=CounterBuffer:62 5635=UserSemantic:64 5636=UserTypeGOOGLE:64 5822=FunctionRoundingModeINTEL:63:23 5823=FunctionDenormModeINTEL:63:24 5825=RegisterALTERA 5826=MemoryALTERA:64 5827=NumbanksALTERA:63 5828=BankwidthALTERA:63 5829=MaxPrivateCopiesALTERA:63 5830=SinglepumpALTERA 5831=DoublepumpALTERA 5832=MaxReplicatesALTERA:63 5833=SimpleDualPortALTERA 5834=MergeALTERA:64:64 5835=BankBitsALTERA:63* 5836=ForcePow2DepthALTERA:63 5883=StridesizeALTERA:63 5884=WordsizeALTERA:63 5885=TrueDualPortALTERA 5899=BurstCoalesceALTERA 5900=CacheSizeALTERA:63 5901=DontStaticallyCoalesceALTERA 5902=PrefetchALTERA:63 5905=StallEnableALTERA 5907=FuseLoopsInFunctionALTERA 5909=MathOpDSPModeALTERA:63:63 5914=AliasScopeINTEL:62 5915=NoAliasINTEL:62 5917=InitiationIntervalALTERA:63 5918=MaxConcurrencyALTERA:63 5919=PipelineEnableALTERA:63 5921=BufferLocationALTERA:63 5944=IOPipeStorageALTERA:63 6080=FunctionFloatingPointModeINTEL:63:26 6085=SingleElementVectorINTEL 6087=VectorComputeCallableFunctionINTEL 6140=MediaBlockIOINTEL 6151=StallFreeALTERA 6170=FPMaxErrorDecorationINTEL:65 6172=LatencyControlLabelALTERA:63 6173=LatencyControlConstraintALTERA:63:63:63 6175=ConduitKernelArgumentALTERA 6176=RegisterMapKernelArgumentALTERA 6177=MMHostInterfaceAddressWidthALTERA:63 6178=MMHostInterfaceDataWidthALTERA:63 6179=MMHostInterfaceLatencyALTERA:63 6180=MMHostInterfaceReadWriteModeALTERA:29 6181=MMHostInterfaceMaxBurstALTERA:63 6182=MMHostInterfaceWaitRequestALTERA:63 6183=StableKernelArgumentALTERA 6188=HostAccessINTEL:30:64 6190=InitModeALTERA:48 6191=ImplementInRegisterMapALTERA:63 6247=ConditionalINTEL:62 6442=CacheControlLoadINTEL:63:49 6443=CacheControlStoreINTEL:63:50 7040=IntrinsicSAMSUNG:63
BuiltIn V 0=Position 1=PointSize 3=ClipDistance 4=CullDistance 5=VertexId 6=InstanceId 7=PrimitiveId 8=InvocationId 9=Layer 10=ViewportIndex 11=TessLevelOuter 12=TessLevelInner 13=TessCoord 14=PatchVertices 15=FragCoord 16=PointCoord 17=FrontFacing 18=SampleId 19=SamplePosition 20=SampleMask 22=FragDepth 23=HelperInvocation 24=NumWorkgroups 25=WorkgroupSize 26=WorkgroupId 27=LocalInvocationId 28=GlobalInvocationId 29=LocalInvocationIndex 30=WorkDim 31=GlobalSize 32=EnqueuedWorkgroupSize 33=GlobalOffset 34=GlobalLinearId 36=SubgroupSize 37=SubgroupMaxSize 38=NumSubgroups 39=NumEnqueuedSubgroups 40=SubgroupId 41=SubgroupLocalInvocationId 42=VertexIndex 43=InstanceIndex 4160=CoreIDARM 4161=CoreCountARM 4162=CoreMaxIDARM 4163=WarpIDARM 4164=WarpMaxIDARM 4416=SubgroupEqMask 4417=SubgroupGeMask 4418=SubgroupGtMask 4419=SubgroupLeMask 4420=SubgroupLtMask 4424=BaseVertex 4425=BaseInstance 4426=DrawIndex 4432=PrimitiveShadingRateKHR 4438=DeviceIndex 4440=ViewIndex 4444=ShadingRateKHR 4492=TileOffsetQCOM 4493=TileDimensionQCOM 4494=TileApronSizeQCOM 4992=BaryCoordNoPerspAMD 4993=BaryCoordNoPerspCentroidAMD 4994=BaryCoordNoPerspSampleAMD 4995=BaryCoordSmoothAMD 4996=BaryCoordSmoothCentroidAMD 4997=BaryCoordSmoothSampleAMD 4998=BaryCoordPullModelAMD 5014=FragStencilRefEXT 5021=RemainingRecursionLevelsAMDX 5073=ShaderIndexAMDX 5122=SamplerHeapEXT 5123=ResourceHeapEXT 5190=HitInstanceLevelAMDX 5253=ViewportMaskNV 5257=SecondaryPositionNV 5258=SecondaryViewportMaskNV 5261=PositionPerViewNV 5262=ViewportMaskPerViewNV 5264=FullyCoveredEXT 5274=TaskCountNV 5275=PrimitiveCountNV 5276=PrimitiveIndicesNV 5277=ClipDistancePerViewNV 5278=CullDistancePerViewNV 5279=LayerPerViewNV 5280=MeshViewCountNV 5281=MeshViewIndicesNV 5286=BaryCoordKHR 5287=BaryCoordNoPerspKHR 5292=FragSizeEXT 5293=FragInvocationCountEXT 5294=PrimitivePointIndicesEXT 5295=PrimitiveLineIndicesEXT 5296=PrimitiveTriangleIndicesEXT 5299=CullPrimitiveEXT 5319=LaunchIdKHR 5320=LaunchSizeKHR 5321=WorldRayOriginKHR 5322=WorldRayDirectionKHR 5323=ObjectRayOriginKHR 5324=ObjectRayDirectionKHR 5325=RayTminKHR 5326=RayTmaxKHR 5327=InstanceCustomIndexKHR 5330=ObjectToWorldKHR 5331=WorldToObjectKHR 5332=HitTNV 5333=HitKindKHR 5334=CurrentRayTimeNV 5335=HitTriangleVertexPositionsKHR 5337=HitMicroTriangleVertexPositionsNV 5344=HitMicroTriangleVertexBarycentricsNV 5351=IncomingRayFlagsKHR 5352=RayGeometryIndexKHR 5359=HitIsSphereNV 5360=HitIsLSSNV 5361=HitSpherePositionNV 5374=WarpsPerSMNV 5375=SMCountNV 5376=WarpIDNV 5377=SMIDNV 5396=HitLSSPositionsNV 5405=HitKindFrontFacingMicroTriangleNV 5406=HitKindBackFacingMicroTriangleNV 5420=HitSphereRadiusNV 5421=HitLSSRadiiNV 5436=ClusterIDNV 6021=CullMaskKHR 6186=DeviceBarrierExecutionValidINTEL
Scope V 0=CrossDevice 1=Device 2=Workgroup 3=Subgroup 4=Invocation 5=QueueFamily 6=ShaderCallKHR
GroupOperation V 0=Reduce 1=InclusiveScan 2=ExclusiveScan 3=ClusteredReduce 6=PartitionedReduceEXT 7=PartitionedInclusiveScanEXT 8=PartitionedExclusiveScanEXT
KernelEnqueueFlags V 0=NoWait 1=WaitKernel 2=WaitWorkGroup
Capability V 0=Matrix 1=Shader 2=Geometry 3=Tessellation 4=Addresses 5=Linkage 6=Kernel 7=Vector16 8=Float16Buffer 9=Float16 10=Float64 11=Int64 12=Int64Atomics 13=ImageBasic 14=ImageReadWrite 15=ImageMipmap 17=Pipes 18=Groups 19=DeviceEnqueue 20=LiteralSampler 21=AtomicStorage 22=Int16 23=TessellationPointSize 24=GeometryPointSize 25=ImageGatherExtended 27=StorageImageMultisample 28=UniformBufferArrayDynamicIndexing 29=SampledImageArrayDynamicIndexing 30=StorageBufferArrayDynamicIndexing 31=StorageImageArrayDynamicIndexing 32=ClipDistance 33=CullDistance 34=ImageCubeArray 35=SampleRateShading 36=ImageRect 37=SampledRect 38=GenericPointer 39=Int8 40=InputAttachment 41=SparseResidency 42=MinLod 43=Sampled1D 44=Image1D 45=SampledCubeArray 46=SampledBuffer 47=ImageBuffer 48=ImageMSArray 49=StorageImageExtendedFormats 50=ImageQuery 51=DerivativeControl 52=InterpolationFunction 53=TransformFeedback 54=GeometryStreams 55=StorageImageReadWithoutFormat 56=StorageImageWriteWithoutFormat 57=MultiViewport 58=SubgroupDispatch 59=NamedBarrier 60=PipeStorage 61=GroupNonUniform 62=GroupNonUniformVote 63=GroupNonUniformArithmetic 64=GroupNonUniformBallot 65=GroupNonUniformShuffle 66=GroupNonUniformShuffleRelative 67=GroupNonUniformClustered 68=GroupNonUniformQuad 69=ShaderLayer 70=ShaderViewportIndex 71=UniformDecoration 4165=CoreBuiltinsARM 4166=TileImageColorReadAccessEXT 4167=TileImageDepthReadAccessEXT 4168=TileImageStencilReadAccessEXT 4174=TensorsARM 4175=StorageTensorArrayDynamicIndexingARM 4176=StorageTensorArrayNonUniformIndexingARM 4191=GraphARM 4201=CooperativeMatrixLayoutsARM 4212=Float8EXT 4213=Float8CooperativeMatrixEXT 4228=Float6EXT 4229=Float4EXT 4230=Float8UnsignedE8M0EXT 4231=MXInt8EXT 4232=BitcastExtractEXT 4422=FragmentShadingRateKHR 4423=SubgroupBallotKHR 4427=DrawParameters 4428=WorkgroupMemoryExplicitLayoutKHR 4429=WorkgroupMemoryExplicitLayout8BitAccessKHR 4430=WorkgroupMemoryExplicitLayout16BitAccessKHR 4431=SubgroupVoteKHR 4433=StorageBuffer16BitAccess 4434=UniformAndStorageBuffer16BitAccess 4435=StoragePushConstant16 4436=StorageInputOutput16 4437=DeviceGroup 4439=MultiView 4441=VariablePointersStorageBuffer 4442=VariablePointers 4445=AtomicStorageOps 4447=SampleMaskPostDepthCoverage 4448=StorageBuffer8BitAccess 4449=UniformAndStorageBuffer8BitAccess 4450=StoragePushConstant8 4464=DenormPreserve 4465=DenormFlushToZero 4466=SignedZeroInfNanPreserve 4467=RoundingModeRTE 4468=RoundingModeRTZ 4471=RayQueryProvisionalKHR 4472=RayQueryKHR 4473=UntypedPointersKHR 4478=RayTraversalPrimitiveCullingKHR 4479=RayTracingKHR 4484=TextureSampleWeightedQCOM 4485=TextureBoxFilterQCOM 4486=TextureBlockMatchQCOM 4495=TileShadingQCOM 4496=CooperativeMatrixConversionQCOM 4498=TextureBlockMatch2QCOM 4504=BFloat16MulAddQCOM 4506=SubgroupSizeQCOM 4509=VectorImageOperationsQCOM 4539=MultipleWaitQueuesQCOM 4543=ImageGatherLinearQCOM 4544=ImageGatherExtendedModesQCOM 5008=Float16ImageAMD 5009=ImageGatherBiasLodAMD 5010=FragmentMaskAMD 5013=StencilExportEXT 5015=ImageReadWriteLodAMD 5016=Int64ImageEXT 5055=ShaderClockKHR 5067=ShaderEnqueueAMDX 5087=QuadControlKHR 5112=Int4TypeINTEL 5114=Int4CooperativeMatrixINTEL 5116=BFloat16TypeKHR 5117=BFloat16DotProductKHR 5118=BFloat16CooperativeMatrixKHR 5120=AbortKHR 5128=DescriptorHeapEXT 5146=ConstantDataKHR 5156=PoisonFreezeKHR 5181=WeakLinkageAMD 5191=RayTracingMultiLevelAccelerationStructureAMDX 5192=RayQueryMultiLevelAccelerationStructureAMDX 5249=SampleMaskOverrideCoverageNV 5251=GeometryShaderPassthroughNV 5254=ShaderViewportIndexLayerEXT 5255=ShaderViewportMaskNV 5259=ShaderStereoViewNV 5260=PerViewAttributesNV 5265=FragmentFullyCoveredEXT 5266=MeshShadingNV 5282=ImageFootprintNV 5283=MeshShadingEXT 5284=FragmentBarycentricKHR 5288=ComputeDerivativeGroupQuadsKHR 5291=FragmentDensityEXT 5297=GroupNonUniformPartitionedEXT 5301=ShaderNonUniform 5302=RuntimeDescriptorArray 5303=InputAttachmentArrayDynamicIndexing 5304=UniformTexelBufferArrayDynamicIndexing 5305=StorageTexelBufferArrayDynamicIndexing 5306=UniformBufferArrayNonUniformIndexing 5307=SampledImageArrayNonUniformIndexing 5308=StorageBufferArrayNonUniformIndexing 5309=StorageImageArrayNonUniformIndexing 5310=InputAttachmentArrayNonUniformIndexing 5311=UniformTexelBufferArrayNonUniformIndexing 5312=StorageTexelBufferArrayNonUniformIndexing 5336=RayTracingPositionFetchKHR 5340=RayTracingNV 5341=RayTracingMotionBlurNV 5345=VulkanMemoryModel 5346=VulkanMemoryModelDeviceScope 5347=PhysicalStorageBufferAddresses 5350=ComputeDerivativeGroupLinearKHR 5353=RayTracingProvisionalKHR 5357=CooperativeMatrixNV 5363=FragmentShaderSampleInterlockEXT 5372=FragmentShaderShadingRateInterlockEXT 5373=ShaderSMBuiltinsNV 5378=FragmentShaderPixelInterlockEXT 5379=DemoteToHelperInvocation 5380=DisplacementMicromapNV 5381=RayTracingOpacityMicromapKHR 5383=ShaderInvocationReorderNV 5388=ShaderInvocationReorderEXT 5390=BindlessTextureNV 5391=RayQueryPositionFetchKHR 5394=CooperativeVectorNV 5404=AtomicFloat16VectorNV 5409=RayTracingDisplacementMicromapNV 5414=RawAccessChainsNV 5418=RayTracingSpheresGeometryNV 5419=RayTracingLinearSweptSpheresGeometryNV 5423=PushConstantBanksNV 5425=LongVectorEXT 5426=Shader64BitIndexingEXT 5429=CooperativeMatrixConversionsEXT 5430=CooperativeMatrixReductionsEXT 5431=CooperativeMatrixConversionsNV 5432=CooperativeMatrixPerElementOperationsEXT 5433=CooperativeMatrixTensorAddressingNV 5434=CooperativeMatrixBlockLoadsNV 5435=CooperativeVectorTrainingNV 5437=RayTracingClusterAccelerationStructureNV 5438=CooperativeMatrixGetCoordinateEXT 5439=TensorAddressingNV 5447=CooperativeMatrixDecodeVectorNV 5453=ShaderEarlyAndLateFragmentTestsEXT 5454=CooperativeVectorEXT 5455=CooperativeVectorTrainingEXT 5568=SubgroupShuffleINTEL 5569=SubgroupBufferBlockIOINTEL 5570=SubgroupImageBlockIOINTEL 5579=SubgroupImageMediaBlockIOINTEL 5582=RoundToInfinityINTEL 5583=FloatingPointModeINTEL 5584=IntegerFunctions2INTEL 5603=FunctionPointersINTEL 5604=IndirectReferencesINTEL 5606=AsmINTEL 5612=AtomicFloat32MinMaxEXT 5613=AtomicFloat64MinMaxEXT 5616=AtomicFloat16MinMaxEXT 5617=VectorComputeINTEL 5619=VectorAnyINTEL 5629=ExpectAssumeKHR 5696=SubgroupAvcMotionEstimationINTEL 5697=SubgroupAvcMotionEstimationIntraINTEL 5698=SubgroupAvcMotionEstimationChromaINTEL 5817=VariableLengthArrayINTEL 5821=FunctionFloatControlINTEL 5824=FPGAMemoryAttributesALTERA 5837=FPFastMathModeINTEL 5844=ArbitraryPrecisionIntegersALTERA 5845=ArbitraryPrecisionFloatingPointALTERA 5886=UnstructuredLoopControlsINTEL 5888=FPGALoopControlsALTERA 5892=KernelAttributesINTEL 5897=FPGAKernelAttributesINTEL 5898=FPGAMemoryAccessesALTERA 5904=FPGAClusterAttributesALTERA 5906=LoopFuseALTERA 5908=FPGADSPControlALTERA 5910=MemoryAccessAliasingINTEL 5916=FPGAInvocationPipeliningAttributesALTERA 5920=FPGABufferLocationALTERA 5922=ArbitraryPrecisionFixedPointALTERA 5935=USMStorageClassesALTERA 5939=RuntimeAlignedAttributeALTERA 5943=IOPipesALTERA 5945=BlockingPipesALTERA 5948=FPGARegALTERA 6016=DotProductInputAll 6017=DotProductInput4x8Bit 6018=DotProductInput4x8BitPacked 6019=DotProduct 6020=RayCullMaskKHR 6022=CooperativeMatrixKHR 6024=ReplicatedCompositesEXT 6025=BitInstructions 6026=GroupNonUniformRotateKHR 6029=FloatControls2 6030=FMAKHR 6032=RayTracingOpacityMicromapExecutionModeKHR 6033=AtomicFloat32AddEXT 6034=AtomicFloat64AddEXT 6089=LongCompositesINTEL 6094=OptNoneEXT 6095=AtomicFloat16AddEXT 6114=DebugInfoModuleINTEL 6115=BFloat16ConversionINTEL 6141=SplitBarrierEXT 6144=ArithmeticFenceEXT 6150=FPGAClusterAttributesV2ALTERA 6161=FPGAKernelAttributesv2INTEL 6162=TaskSequenceALTERA 6169=FPMaxErrorINTEL 6171=FPGALatencyControlALTERA 6174=FPGAArgumentInterfacesALTERA 6185=DeviceBarrierINTEL 6187=GlobalVariableHostAccessINTEL 6189=GlobalVariableFPGADecorationsALTERA 6207=SubgroupBitcastShuffleINTEL 6209=Float8MatrixMultiplyAccumulateINTEL 6210=Float4MatrixMultiplyAccumulateINTEL 6215=FloatConversionsFToFINTEL 6216=FloatConversionsFToSINTEL 6220=SubgroupBufferPrefetchINTEL 6226=BFloat16ArithmeticEXT 6228=Subgroup2DBlockIOINTEL 6229=Subgroup2DBlockTransformINTEL 6230=Subgroup2DBlockTransposeINTEL 6236=SubgroupMatrixMultiplyAccumulateINTEL 6241=TernaryBitwiseFunctionINTEL 6243=UntypedVariableLengthArrayINTEL 6245=SpecConditionalINTEL 6246=FunctionVariantsINTEL 6255=AtomicBFloat16AddINTEL 6256=AtomicBFloat16MinMaxINTEL 6257=PredicatedIOINTEL 6260=AtomicInt16CompareExchangeINTEL 6261=Int16AtomicsINTEL 6262=AtomicBFloat16LoadStoreINTEL 6265=RoundedDivideSqrtINTEL 6266=PauseINTEL 6400=GroupUniformArithmeticKHR 6425=TensorFloat32RoundingINTEL 6427=MaskedGatherScatterINTEL 6441=CacheControlsINTEL 6460=RegisterLimitsINTEL 6528=BindlessImagesINTEL 6912=DotProductFloat16AccFloat32VALVE 6913=DotProductFloat16AccFloat16VALVE 6914=DotProductBFloat16AccVALVE 6915=DotProductFloat8AccFloat32VALVE 7041=IntrinsicSAMSUNG
RayQueryIntersection V 0=RayQueryCandidateIntersectionKHR 1=RayQueryCommittedIntersectionKHR
RayQueryCommittedIntersectionType V 0=RayQueryCommittedIntersectionNoneKHR 1=RayQueryCommittedIntersectionTriangleKHR 2=RayQueryCommittedIntersectionGeneratedKHR
RayQueryCandidateIntersectionType V 0=RayQueryCandidateIntersectionTriangleKHR 1=RayQueryCandidateIntersectionAABBKHR
PackedVectorFormat V 0=PackedVectorFormat4x8Bit
CooperativeMatrixOperands B 0=NoneKHR 1=MatrixASignedComponentsKHR 2=MatrixBSignedComponentsKHR 4=MatrixCSignedComponentsKHR 8=MatrixResultSignedComponentsKHR 16=SaturatingAccumulationKHR
CooperativeMatrixLayout V 0=RowMajorKHR 1=ColumnMajorKHR 4202=RowBlockedInterleavedARM 4203=ColumnBlockedInterleavedARM
CooperativeMatrixUse V 0=MatrixAKHR 1=MatrixBKHR 2=MatrixAccumulatorKHR
CooperativeMatrixReduce B 1=Row 2=Column 4=2x2
TensorClampMode V 0=Undefined 1=Constant 2=ClampToEdge 3=Repeat 4=RepeatMirrored
TensorAddressingOperands B 0=None 1=TensorView:62 2=DecodeFunc:62 4=DecodeVectorFunc:62
InitializationModeQualifier V 0=InitOnDeviceReprogramALTERA 1=InitOnDeviceResetALTERA
LoadCacheControl V 0=UncachedINTEL 1=CachedINTEL 2=StreamingINTEL 3=InvalidateAfterReadINTEL 4=ConstCachedINTEL
StoreCacheControl V 0=UncachedINTEL 1=WriteThroughINTEL 2=WriteBackINTEL 3=StreamingINTEL
NamedMaximumNumberOfRegisters V 0=AutoINTEL
MatrixMultiplyAccumulateOperands B 0=None 1=MatrixASignedComponentsINTEL 2=MatrixBSignedComponentsINTEL 4=MatrixCBFloat16INTEL 8=MatrixResultBFloat16INTEL 16=MatrixAPackedInt8INTEL 32=MatrixBPackedInt8INTEL 64=MatrixAPackedInt4INTEL 128=MatrixBPackedInt4INTEL 256=MatrixATF32INTEL 512=MatrixBTF32INTEL 1024=MatrixAPackedFloat16INTEL 2048=MatrixBPackedFloat16INTEL 4096=MatrixAPackedBFloat16INTEL 8192=MatrixBPackedBFloat16INTEL 16384=MatrixAPackedFloat8E4M3INTEL 32768=MatrixBPackedFloat8E4M3INTEL 65536=MatrixAPackedFloat8E5M2INTEL 131072=MatrixBPackedFloat8E5M2INTEL 262144=MatrixAPackedFloat4E2M1INTEL 524288=MatrixBPackedFloat4E2M1INTEL
FPEncoding V 0=BFloat16KHR 4214=Float8E4M3EXT 4215=Float8E5M2EXT 4223=Float6E2M3EXT 4224=Float6E3M2EXT 4225=Float4E2M1EXT 4226=Float8UnsignedE8M0EXT 4227=MXInt8EXT
CooperativeVectorMatrixLayout V 0=RowMajorEXT 1=ColumnMajorEXT 2=InferencingOptimalEXT 3=TrainingOptimalEXT
ComponentType V 0=Float16EXT 1=Float32EXT 2=Float64EXT 3=SignedInt8EXT 4=SignedInt16EXT 5=SignedInt32EXT 6=SignedInt64EXT 7=UnsignedInt8EXT 8=UnsignedInt16EXT 9=UnsignedInt32EXT 10=UnsignedInt64EXT 1000491000=SignedInt8PackedEXT 1000491001=UnsignedInt8PackedEXT 1000491002=FloatE4M3EXT 1000491003=FloatE5M2EXT
GatherModes V 0=Gather4x1QCOM 1=GatherDQCOM 2=GatherH2QCOM 3=GatherV2QCOM
AccessShape V 0=AccessShape2x1QCOM 1=AccessShape3x1QCOM 2=AccessShape4x1QCOM 3=AccessShape2x2QCOM
IdResultType I
IdResult I
IdMemorySemantics I
IdScope I
IdRef I
LiteralInteger L
LiteralString L
LiteralFloat L
LiteralContextDependentNumber L
LiteralExtInstInteger L
LiteralSpecConstantOpInteger L
PairLiteralIntegerIdRef C 63 62
PairIdRefLiteralInteger C 62 63
PairIdRefIdRef C 62 62
TensorOperands B 0=NoneARM 1=NontemporalARM 2=OutOfBoundsValueARM:62 4=MakeElementAvailableARM:62 8=MakeElementVisibleARM:62 16=NonPrivateElementARM`;
export const GLSL = '1=Round 2=RoundEven 3=Trunc 4=FAbs 5=SAbs 6=FSign 7=SSign 8=Floor 9=Ceil 10=Fract 11=Radians 12=Degrees 13=Sin 14=Cos 15=Tan 16=Asin 17=Acos 18=Atan 19=Sinh 20=Cosh 21=Tanh 22=Asinh 23=Acosh 24=Atanh 25=Atan2 26=Pow 27=Exp 28=Log 29=Exp2 30=Log2 31=Sqrt 32=InverseSqrt 33=Determinant 34=MatrixInverse 35=Modf 36=ModfStruct 37=FMin 38=UMin 39=SMin 40=FMax 41=UMax 42=SMax 43=FClamp 44=UClamp 45=SClamp 46=FMix 47=IMix 48=Step 49=SmoothStep 50=Fma 51=Frexp 52=FrexpStruct 53=Ldexp 54=PackSnorm4x8 55=PackUnorm4x8 56=PackSnorm2x16 57=PackUnorm2x16 58=PackHalf2x16 59=PackDouble2x32 60=UnpackSnorm2x16 61=UnpackUnorm2x16 62=UnpackHalf2x16 63=UnpackSnorm4x8 64=UnpackUnorm4x8 65=UnpackDouble2x32 66=Length 67=Distance 68=Cross 69=Normalize 70=FaceForward 71=Reflect 72=Refract 73=FindILsb 74=FindSMsb 75=FindUMsb 76=InterpolateAtCentroid 77=InterpolateAtSample 78=InterpolateAtOffset 79=NMin 80=NMax 81=NClamp';
