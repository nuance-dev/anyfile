// Tables from the CatBoost schema (Apache-2.0), made short: "name type default" in file order, * for many. t table, s struct, e list of names, u one of several.
export default {
  TModelCore: "t;FormatVersion s;ModelTrees TModelTrees;InfoMap TKeyValue*;ModelPartIds s*",
  TModelTrees: "t;ApproxDimension i32;TreeSplits i32*;TreeSizes i32*;TreeStartOffsets i32*;CatFeatures TCatFeature*;FloatFeatures TFloatFeature*;OneHotFeatures TOneHotFeature*;CtrFeatures TCtrFeature*;LeafValues f64*;LeafWeights f64*;NonSymmetricStepNodes TNonSymmetricTreeStepNode*;NonSymmetricNodeIdToLeafId u32*;TextFeatures TTextFeature*;EstimatedFeatures TEstimatedFeature*;Scale f64 1;Bias f64;MultiBias f64*;RepackedBins TRepackedBin*;EmbeddingFeatures TEmbeddingFeature*",
  TCatFeature: "t;Index i32 -1;FlatIndex i32 -1;FeatureId s;UsedInModel b 1",
  TFloatFeature: "t;HasNans b;Index i32 -1;FlatIndex i32 -1;Borders f32*;FeatureId s;NanValueTreatment ENanValueTreatment",
  ENanValueTreatment: "ei8;0 AsIs;1 AsFalse;2 AsTrue",
  TOneHotFeature: "t;Index i32 -1;Values i32*;StringValues s*",
  TCtrFeature: "",
  TNonSymmetricTreeStepNode: "s;LeftSubtreeDiff u16;RightSubtreeDiff u16",
  TTextFeature: "t;Index i32 -1;FlatIndex i32 -1;FeatureId s;UsedInModel b 1",
  TEstimatedFeature: "t;SourceFeatureIndex i32 -1;CalcerId TGuid;LocalIndex i32 -1;Borders f32*;SourceFeatureType ESourceFeatureType",
  TGuid: "",
  ESourceFeatureType: "ei8;0 Text;1 Embedding",
  TRepackedBin: "s;FeatureIndex u16;XorMask u8;SplitIdx u8",
  TEmbeddingFeature: "t;Index i32 -1;FlatIndex i32 -1;FeatureId s;Dimension i32;UsedInModel b 1",
  TKeyValue: "t;Key s;Value s",
} as Record<string, string>;
