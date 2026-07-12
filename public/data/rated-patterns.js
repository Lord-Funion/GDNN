window.GDNN_RATED_PATTERNS = {
  "version": 1,
  "method": "Ground spike motifs and pacing gaps from the two most-liked complete rated records.",
  "dataset": {
    "name": "Geometry Dash Level Dataset",
    "url": "https://huggingface.co/datasets/yusp48/geometry-dash-levels"
  },
  "sources": [
    {
      "id": 6508283,
      "name": "ReTraY",
      "likes": 7445237,
      "stars": 2,
      "featureScore": 7730,
      "sampledGroundSpikes": 2
    },
    {
      "id": 4454123,
      "name": "Sonar",
      "likes": 5726143,
      "stars": 2,
      "featureScore": 6420,
      "sampledGroundSpikes": 23
    }
  ],
  "motifs": [
    {
      "sourceId": 6508283,
      "offsets": [
        0.0
      ],
      "weight": 4
    },
    {
      "sourceId": 4454123,
      "offsets": [
        0.0,
        22.0
      ],
      "weight": 3
    },
    {
      "sourceId": 4454123,
      "offsets": [
        0.0,
        24.0
      ],
      "weight": 3
    },
    {
      "sourceId": 4454123,
      "offsets": [
        0.0,
        22.0,
        46.0
      ],
      "weight": 3
    }
  ],
  "pacing": [
    158.0,
    194.0,
    201.8,
    272.0,
    284.0,
    430.0,
    518.2
  ]
};
