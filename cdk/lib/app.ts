#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { ObservabilityStack } from './observability-stack';

const app = new cdk.App();

// Get environment from context or default
const environment = app.node.tryGetContext('environment') || 'dev';

new ObservabilityStack(app, `GBOToolkit-${environment}`, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1',
  },
  environment,
  description: 'Game Backend Observability Toolkit Infrastructure',
});

app.synth();
