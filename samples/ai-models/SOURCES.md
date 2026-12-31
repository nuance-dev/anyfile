# Samples of trained models

Bigger files, and files whose licence is not stated, are in remote.json.

## Made for this project, with the program each format belongs to

Trained on the digits, iris and wine tables that come with scikit-learn, or on the text of Alice's Adventures in Wonderland (Project Gutenberg, public domain in the USA). Free to use (CC0).

- PyTorch: digits.pt, digits.ckpt, digits-2019.pth (the older layout), digits-traced.pt
- safetensors: digits.safetensors; adapter.safetensors (the layout of a LoRA adapter, filled with random numbers, made for the test)
- Keras: digits.keras, digits.h5, digits.weights.h5
- coremltools: digits.mlmodel, digits.mlpackage.zip
- XGBoost: wine.xgb.json, wine.ubj. LightGBM: wine.lgb.txt. CatBoost: iris.cbm, iris-lossguide.cbm, iris.catboost.json
- scikit-learn: iris-tree.joblib, iris-forest.joblib, wine-pipeline.pkl
- gensim: alice-words.bin, alice-words.vec, alice-fasttext.bin (saved in the layout of fastText)
- Faiss: digits-flat.index, digits-ivf.faiss, digits-hnsw.faiss, digits-pq.faiss
- spaCy: alice.spacy. SentencePiece: alice-spm.model
- gguf: tiny-llama-layout.gguf (the layout of a small Llama, filled with random numbers, made for the test)

## Made for the test, from the public description of the format

These were not saved by the program itself. Free to use (CC0).

- digits.cfg, digits.weights (Darknet)
- digits.pdparams, digits.pdmodel (PaddlePaddle; the second through its own framework.proto)
- digits-web.json (TensorFlow.js; the network is the one Keras wrote, the numbers are left out)
- glove.alice.24d.txt (the text layout of GloVe)
- tokenizer.json, alice.tiktoken (the first was read back by the tokenizers library)

## Converted

- super-resolution.ort (ONNX Runtime), super-resolution.mnn (MNN), x-super-resolution.xml and .bin (OpenVINO): from super-resolution-10.onnx, https://github.com/onnx/models, Apache-2.0

## Downloaded

| File | From | Licence |
| --- | --- | --- |
| digits.onnx | https://github.com/onnx/models (mnist-12) | Apache-2.0 |
| whisper-tiny.ggml | https://github.com/ggml-org/whisper.cpp, models/for-tests-ggml-tiny.bin | MIT |
| person-detect.tflite, speech.tflite | https://github.com/tensorflow/tflite-micro | Apache-2.0 |
| saved_model.pb, variables.index, variables.data-00000-of-00001 | https://github.com/tensorflow/serving, saved_model_half_plus_two_cpu | Apache-2.0 |
| adding.pb | https://github.com/tensorflow/tensorflow, lite/testdata/multi_add.pb | Apache-2.0 |
| adding-text.pbtxt | https://github.com/tensorflow/tensorflow, core/grappler/costs/graph_properties_testdata/simple_function.pbtxt | Apache-2.0 |
| googlenet.prototxt, lenet.prototxt | https://github.com/BVLC/caffe | BSD-2-Clause |
| sharpen.caffemodel | https://github.com/WeChatCV/opencv_3rdparty, branch wechat_qrcode, sr.caffemodel | Apache-2.0 |
| yolov3-tiny.cfg | https://github.com/pjreddie/darknet | public domain |
| squeezenet.param, shufflenet.param | https://github.com/Tencent/ncnn, benchmark | BSD-3-Clause |
| perceptron-symbol.json | https://github.com/apache/mxnet, tests/python/unittest/save_000800.json | Apache-2.0 |
| text-direction.json | https://huggingface.co/PaddlePaddle/PP-LCNet_x0_25_textline_ori | Apache-2.0 |
| iris-tree.pmml | https://github.com/autodeployai/pmml4s, single_iris_dectree.xml | Apache-2.0 |
| face-finder-lbp.xml | https://github.com/opencv/opencv, data/lbpcascades/lbpcascade_frontalface.xml | Apache-2.0 |

Names, folders and addresses of the people who saved these files were blanked in these copies.
